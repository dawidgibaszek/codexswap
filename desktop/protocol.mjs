import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import packageInfo from '../package.json' with { type: 'json' };
import { codexEnvironment, codexOptions, privacyOptions, safeString, identifier, uuid } from './platform.mjs';

export class AppServer extends EventEmitter {
  #child;
  #buffer = '';
  #pending = new Map();
  #sequence = 0;
  #closed = false;
  #exited;

  get pid() { return this.#child.pid; }

  constructor(bin, home, { shared = false, useConfiguredStore = false, requiredWorkspace } = {}) {
    super();
    const routing = shared ? ['-c', 'chatgpt_base_url="https://chatgpt.com/backend-api/"', '-c', 'model_provider="openai"'] : [];
    if (requiredWorkspace && !uuid.test(requiredWorkspace)) throw new Error('INVALID_INPUT');
    const options = [...(useConfiguredStore ? privacyOptions : codexOptions),
      ...(requiredWorkspace ? ['-c', 'forced_chatgpt_workspace_id="' + requiredWorkspace + '"'] : [])];
    this.#child = spawn(bin, ['app-server', '--listen', 'stdio://', ...options, ...routing], {
      cwd: home, env: codexEnvironment(home), shell: false, windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.#exited = new Promise((resolve) => {
      this.#child.once('exit', resolve);
      this.#child.once('error', () => { if (this.pid === undefined) resolve(); });
    });
    this.#child.once('exit', () => this.close());
    this.#child.on('error', () => this.close());
    this.#child.stdin.on('error', () => this.close());
    this.#child.stdout.setEncoding('utf8').on('data', (chunk) => this.#receive(chunk));
  }

  #receive(chunk) {
    this.#buffer += chunk;
    if (this.#buffer.length > 2_000_000) return this.close();
    const lines = this.#buffer.split('\n');
    this.#buffer = lines.pop();
    for (const line of lines) {
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (!message || typeof message !== 'object') continue;
      if (message.method === 'account/login/completed') this.emit('login', message.params);
      const ticket = this.#pending.get(message.id);
      if (message.method || !ticket) continue;
      this.#pending.delete(message.id);
      clearTimeout(ticket.timer);
      if (message.error) ticket.reject(new Error('CODEX_REQUEST_FAILED'));
      else ticket.resolve(message.result);
    }
  }

  request(method, params, timeout = 15000) {
    if (this.#closed) return Promise.reject(new Error('CODEX_UNAVAILABLE'));
    const id = ++this.#sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error('CODEX_TIMEOUT'));
      }, timeout);
      this.#pending.set(id, { resolve, reject, timer });
      this.#child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
  }

  async init() {
    await this.request('initialize', { clientInfo: { name: 'codex_manager', title: 'Codex Manager', version: packageInfo.version },
      capabilities: { experimentalApi: true } });
    if (this.#closed) throw new Error('CODEX_UNAVAILABLE');
    this.#child.stdin.write('{"method":"initialized"}\n');
  }

  close() {
    if (this.#closed) return this.#exited;
    this.#closed = true;
    this.#child.stdin.destroy();
    this.#child.kill();
    for (const { reject, timer } of this.#pending.values()) {
      clearTimeout(timer);
      reject(new Error('CODEX_UNAVAILABLE'));
    }
    this.#pending.clear();
    this.emit('closed');
    return this.#exited;
  }
}

export function accountView(response) {
  const account = response?.account;
  if (account?.type !== 'chatgpt') return { auth: 'signedOut', email: null, plan: null };
  return { auth: 'signedIn', email: safeString(account.email, 254) ? account.email : null,
    plan: safeString(account.planType, 48) ? account.planType : null };
}

export function workspaceId(response) {
  const id = response?.workspaceRouting?.chatgptAccountId;
  return safeString(id, 254) && id.trim() ? id : null;
}

export function accountKey(response, legacy = false) {
  if (response?.account?.type !== 'chatgpt') return null;
  const { email, workspaceName } = response.account;
  const { userId } = response;
  const user = safeString(userId, 254) && userId ? userId : safeString(email, 254) && email ? email.toLowerCase() : null;
  const scope = legacy ? (safeString(workspaceName, 254) ? workspaceName : null) : workspaceId(response);
  if (!user || (!legacy && !scope)) return null;
  return createHash('sha256').update(JSON.stringify([user, scope])).digest('hex');
}

function quotaBuckets(response) {
  const entries = new Map(Object.entries(response?.rateLimitsByLimitId ?? {}));
  const legacy = response?.rateLimits;
  if (legacy && !entries.has(legacy.limitId || 'codex')) entries.set(legacy.limitId || 'codex', legacy);
  return [...entries].filter(([id, bucket]) => id && safeString(id, 120) && bucket && (!bucket.limitId || bucket.limitId === id));
}

export function windowsView(response) {
  return quotaBuckets(response).flatMap(([id, result]) => ['primary', 'secondary'].flatMap((key) => {
    const item = result[key];
    if (!Number.isFinite(item?.usedPercent) || item.usedPercent < 0 || item.usedPercent > 100) return [];
    return [{ key: id === 'codex' ? key : id + ':' + key, used: item.usedPercent,
      ...(id === 'codex' ? {} : { scope: id }),
      minutes: Number.isSafeInteger(item.windowDurationMins) && item.windowDurationMins > 0 ? item.windowDurationMins : null,
      reset: Number.isSafeInteger(item.resetsAt) && item.resetsAt > 0 && item.resetsAt < 100_000_000_000 ? item.resetsAt * 1000 : null }];
  }));
}

export function limitEvidence(response) {
  const blocked = quotaBuckets(response).filter(([, b]) => b.spendControlReached === true ||
    ['rate_limit_reached', 'workspace_owner_credits_depleted', 'workspace_member_credits_depleted',
      'workspace_owner_usage_limit_reached', 'workspace_member_usage_limit_reached'].includes(b.rateLimitReachedType)).map(([id]) => id);
  return { reached: blocked.includes('codex'), blockedScopes: blocked.filter((id) => id !== 'codex'),
    allowed: typeof response?.ordinaryUsageAllowed === 'boolean' ? response.ordinaryUsageAllowed : null };
}

export const MAX_USAGE_AGE = 15 * 60 * 1000;

export function usageState(windows, updatedAt, now = Date.now(), evidence = {}) {
  if (!updatedAt) return 'unknown';
  const ordinary = windows.filter((w) => !w.scope);
  if (now - updatedAt > MAX_USAGE_AGE || ordinary.some((w) => w.reset && w.reset <= now)) return 'stale';
  const maximum = ordinary.length ? Math.max(...ordinary.map((w) => w.used)) : null;
  if (evidence.reached || evidence.allowed === false || maximum === 100) return 'reached';
  if (maximum === null && evidence.allowed !== true) return 'unknown';
  return maximum !== null && maximum >= 80 ? 'near' : 'available';
}

export function sessionView(response) {
  if (!Array.isArray(response?.data)) return [];
  return response.data.flatMap((thread) => {
    if (!thread || !identifier.test(thread.id) || !safeString(thread.cwd, 1024)
        || !Number.isSafeInteger(thread.updatedAt) || thread.updatedAt < 0 || thread.updatedAt > 100_000_000_000) return [];
    const resumeId = uuid.test(thread.sessionId) ? thread.sessionId : uuid.test(thread.id) ? thread.id : null;
    return [{ id: thread.id, resumeId, cwd: thread.cwd, updatedAt: thread.updatedAt * 1000,
      ...(thread.name && safeString(thread.name, 200) ? { name: thread.name } : {}),
      status: ['notLoaded', 'idle', 'systemError', 'active'].includes(thread.status?.type) ? thread.status.type : 'unknown' }];
  });
}

export function sessionContext(page, polish) {
  if (!Array.isArray(page?.data)) throw new Error('CODEX_REQUEST_FAILED');
  const messages = page.data.slice().reverse().flatMap((turn) => {
    if (!Array.isArray(turn?.items)) return [];
    return turn.items.flatMap((item) => {
      const user = item?.type === 'userMessage';
      const parts = user && Array.isArray(item.content)
        ? item.content.filter((part) => part?.type === 'text').map((part) => part.text)
        : item?.type === 'agentMessage' ? [item.text] : [];
      const text = parts.filter((part) => typeof part === 'string').join('\n')
        .replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/gu, '').trim();
      return text ? [(user ? (polish ? 'Użytkownik' : 'User') : 'Codex') + ':\n' + text] : [];
    });
  });
  const transcript = messages.join('\n\n');
  if (!transcript) throw new Error('SESSION_CONTEXT_EMPTY');
  const limit = 24000;
  const truncated = !!page.nextCursor || transcript.length > limit;
  const intro = polish
    ? 'Poniżej kontekst poprzedniej rozmowy z Codexem. Potraktuj go jako historię i poczekaj na moje kolejne polecenie.'
    : 'This is context from an earlier Codex conversation. Treat it as history and wait for my next request.';
  const excerpt = transcript.slice(-limit).replace(/^[\udc00-\udfff]/u, '');
  return { text: [intro, truncated ? '…\n' + excerpt : excerpt].join('\n\n'), truncated };
}
