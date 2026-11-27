import { randomUUID } from 'node:crypto';
import { identifier, safeString } from './platform.mjs';

const approvals = {
  'item/commandExecution/requestApproval': 'command',
  'item/fileChange/requestApproval': 'files',
};
const maxText = 100_000;
const text = (value, limit = maxText) => typeof value === 'string' ? value.slice(0, limit) : '';

function messageView(item) {
  if (typeof item?.id !== 'string') return;
  if (item.type === 'userMessage') {
    const content = Array.isArray(item.content) ? item.content : [];
    const parts = content.map((part) => {
      if (part?.type === 'text') return text(part.text);
      if (['image', 'localImage'].includes(part?.type)) return '[Image]';
      if (['skill', 'mention'].includes(part?.type)) return text(part.name, 256);
      return '';
    });
    return { id: item.id, role: 'user', text: text(parts.filter(Boolean).join('\n')) };
  }
  if (item.type === 'agentMessage') return { id: item.id, role: 'assistant', text: text(item.text) };
}

export class Chat {
  id = randomUUID();
  messages = new Map();
  pendingApprovals = new Map();
  fileChanges = new Map();
  cursor = null;
  revision = 0;
  loadingHistory = false;
  models = null;
  modelOverride = null;
  running = false;
  sending = false;
  stopping = false;
  notice = null;
  turnId = null;
  disconnected = false;
  closing = false;
  timer = null;

  constructor({ server, profile, account, project, thread, title, verify, publish }) {
    Object.assign(this, { server, profile, account, project, thread, title, verify, publish });
    server.on('notification', (method, params) => this.notify(method, params));
    server.on('serverRequest', (request) => this.requestApproval(request));
    server.once('closed', () => {
      this.disconnected = true;
      this.finish();
      if (!this.closing) {
        this.notice = 'disconnected';
        this.update();
      }
    });
  }

  async open() {
    const result = this.thread
      ? await this.server.request('thread/resume', { threadId: this.thread, cwd: this.project, excludeTurns: true }, 30000)
      : await this.server.request('thread/start', { cwd: this.project }, 30000);
    const thread = result?.thread;
    if (this.disconnected || !identifier.test(thread?.id) || (this.thread && thread.id !== this.thread)) {
      throw new Error('CODEX_REQUEST_FAILED');
    }
    if (thread.status?.type === 'active') throw new Error('SESSION_ACTIVE');
    const resumed = !!this.thread;
    this.thread = thread.id;
    this.title = text(thread.name, 200) || this.title;
    this.defaultModel = safeString(result.model, 120) ? result.model : '';
    this.modelProvider = safeString(result.modelProvider, 120) ? result.modelProvider : null;
    if (resumed) await this.loadHistory();
    await this.loadModels().catch(() => {});
    return this.snapshot();
  }

  async loadModels() {
    if (this.closing || this.disconnected) throw new Error('CODEX_UNAVAILABLE');
    const models = new Map();
    const cursors = new Set();
    let cursor;
    do {
      const page = await this.server.request('model/list', {
        includeHidden: false, limit: 100, modelProvider: this.modelProvider, ...(cursor ? { cursor } : {}),
      }, 5000);
      if (!Array.isArray(page?.data)) throw new Error('CODEX_REQUEST_FAILED');
      for (const item of page.data) {
        if (item?.hidden || !item?.model || !safeString(item.model, 120)) continue;
        models.set(item.model, { id: item.model, label: safeString(item.displayName, 120) && item.displayName ? item.displayName : item.model });
      }
      cursor = page.nextCursor;
      if (cursor && (!safeString(cursor, 8192) || cursors.has(cursor) || cursors.size === 9)) {
        throw new Error('CODEX_REQUEST_FAILED');
      }
      if (cursor) cursors.add(cursor);
    } while (cursor);
    if (this.defaultModel && !models.has(this.defaultModel)) {
      models.set(this.defaultModel, { id: this.defaultModel, label: this.defaultModel });
    }
    this.models = [...models.values()];
    this.update();
    return this.snapshot();
  }

  selectModel(model) {
    if (this.closing || this.disconnected) throw new Error('CODEX_UNAVAILABLE');
    if (this.running || this.sending) throw new Error('BUSY');
    if (!this.models?.some(({ id }) => id === model)) throw new Error('INVALID_INPUT');
    if (model !== (this.modelOverride ?? this.defaultModel)) {
      this.modelOverride = model;
      this.update();
    }
    return this.snapshot();
  }

  snapshot() {
    return {
      id: this.id, thread: this.thread, revision: this.revision, account: this.account, project: this.project,
      title: this.title, model: this.modelOverride ?? this.defaultModel, models: this.models,
      running: this.running, stopping: this.stopping, interruptible: !!this.turnId,
      disconnected: this.disconnected, more: !!this.cursor, notice: this.notice,
      messages: [...this.messages.values()], approvals: [...this.pendingApprovals.values()].map(({ view }) => view),
    };
  }

  update() {
    this.revision++;
    if (this.timer || this.closing || !this.thread) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.closing) this.publish(this.snapshot());
    }, 75);
  }

  async loadHistory() {
    if (this.loadingHistory) throw new Error('BUSY');
    this.loadingHistory = true;
    try {
      const oldCursor = this.cursor;
      const page = await this.server.request('thread/turns/list', {
        threadId: this.thread, sortDirection: 'desc', itemsView: 'summary', limit: 8,
        ...(oldCursor ? { cursor: oldCursor } : {}),
      });
      if (!Array.isArray(page?.data)) throw new Error('CODEX_REQUEST_FAILED');
      const older = new Map();
      for (const turn of [...page.data].reverse()) {
        for (const item of Array.isArray(turn?.items) ? turn.items : []) {
          const message = messageView(item);
          if (message?.text && !this.messages.has(message.id)) older.set(message.id, message);
        }
      }
      this.messages = new Map([...older, ...this.messages]);
      this.cursor = typeof page.nextCursor === 'string' && page.nextCursor !== oldCursor ? page.nextCursor : null;
      this.update();
      return this.snapshot();
    } finally { this.loadingHistory = false; }
  }

  async send(input) {
    if (this.closing || this.disconnected) throw new Error('CODEX_UNAVAILABLE');
    if (this.running || this.sending) throw new Error('BUSY');
    if (typeof input !== 'string' || !input.trim() || input.length > 32000) throw new Error('INVALID_INPUT');
    this.running = true;
    this.sending = true;
    this.notice = null;
    this.update();
    try {
      await this.verify();
      const result = await this.server.request('turn/start', {
        threadId: this.thread, input: [{ type: 'text', text: input, text_elements: [] }],
        ...(this.modelOverride ? { model: this.modelOverride } : {}),
      }, 30000);
      if (this.running && !this.turnId) {
        this.turnId = result?.turn?.id;
        this.update();
      }
      return this.snapshot();
    } catch (error) {
      this.finish();
      if (error.message === 'CODEX_TIMEOUT' || error.message === 'ACCOUNT_MISMATCH' || error.message === 'LOGIN_REQUIRED') {
        void this.server.close();
      }
      this.update();
      throw error;
    } finally { this.sending = false; }
  }

  async interrupt() {
    if (!this.running || !this.turnId || this.stopping) return false;
    this.stopping = true;
    this.update();
    try {
      await this.server.request('turn/interrupt', { threadId: this.thread, turnId: this.turnId });
      return true;
    } catch (error) {
      this.stopping = false;
      this.update();
      throw error;
    }
  }

  finish() {
    this.running = false;
    this.turnId = null;
    this.stopping = false;
    this.pendingApprovals.clear();
    this.fileChanges.clear();
  }

  notify(method, params) {
    if (!this.thread || params?.threadId !== this.thread || this.closing) return;
    if (method === 'thread/name/updated') {
      this.title = text(params.threadName, 200) || this.title;
      this.update();
      return;
    }
    if (method === 'turn/started') {
      this.running = true;
      this.turnId = params.turn?.id;
      this.update();
      return;
    }
    if (method === 'serverRequest/resolved') {
      if (this.pendingApprovals.delete(params.requestId)) this.update();
      return;
    }
    if (method === 'turn/completed') {
      if (this.turnId && this.turnId !== params.turn?.id) return;
      for (const item of Array.isArray(params.turn?.items) ? params.turn.items : []) {
        const message = messageView(item);
        if (message?.text) this.messages.set(message.id, message);
      }
      this.finish();
      const status = params.turn?.status;
      if (status === 'failed') this.notice = this.notice ?? 'failed';
      if (status === 'interrupted') this.notice = 'interrupted';
      this.update();
      return;
    }
    if (!this.running || (this.turnId && params.turnId !== this.turnId)) return;
    if (method === 'item/agentMessage/delta' && typeof params.itemId === 'string') {
      const previous = this.messages.get(params.itemId)?.text ?? '';
      this.messages.set(params.itemId, { id: params.itemId, role: 'assistant', text: text(previous + text(params.delta)) });
      this.update();
    } else if (method === 'item/started' || method === 'item/completed') {
      const item = params.item;
      const message = messageView(item);
      if (message?.text) {
        this.messages.set(message.id, message);
        this.update();
      }
      if (item?.type === 'fileChange' && Array.isArray(item.changes)) {
        this.fileChanges.set(item.id, item.changes.map((change) => change.path).filter((file) => typeof file === 'string'));
      }
    }
  }

  requestApproval({ id, method, params }) {
    const kind = Object.hasOwn(approvals, method) ? approvals[method] : null;
    if (!this.running || this.closing || params?.threadId !== this.thread ||
        (this.turnId && params.turnId !== this.turnId) || !kind) {
      this.server.rejectRequest(id);
      if (this.running && !kind && !this.closing) {
        this.notice = 'unsupported';
        this.update();
      }
      return;
    }
    const command = kind === 'command' ? text(params.command, 8000) : '';
    const cwd = kind === 'command' ? text(params.cwd, 1024) : '';
    const host = kind === 'command' ? text(params.networkApprovalContext?.host, 512) : '';
    const root = kind === 'files' ? text(params.grantRoot, 1024) : '';
    const files = kind === 'files' ? this.fileChanges.get(params.itemId) ?? [] : [];
    const complete = [params.command, params.cwd, params.networkApprovalContext?.host, params.grantRoot]
      .every((value, index) => value == null || (typeof value === 'string' && value.length <= [8000, 1024, 512, 1024][index]));
    const view = { token: randomUUID(), kind, command, cwd, host, root,
      files: files.slice(0, 30).map((file) => text(file, 512)), reason: text(params.reason, 2000),
      canAccept: complete && (kind === 'command' ? !!(command || host)
        : !!(root || files.length) && files.length <= 30 && files.every((file) => file.length <= 512)) };
    this.pendingApprovals.set(id, { view });
    this.update();
  }

  decide(token, accepted) {
    if (this.closing || this.disconnected) throw new Error('CODEX_UNAVAILABLE');
    const entry = [...this.pendingApprovals].find(([, { view }]) => view.token === token);
    if (!entry || (accepted && !entry[1].view.canAccept)) throw new Error('INVALID_INPUT');
    this.server.reply(entry[0], { decision: accepted ? 'accept' : 'decline' });
    this.pendingApprovals.delete(entry[0]);
    this.update();
    return true;
  }

  async close(interrupt = false) {
    this.closing = true;
    clearTimeout(this.timer);
    if (interrupt && this.turnId && !this.stopping) {
      await this.server.request('turn/interrupt', { threadId: this.thread, turnId: this.turnId }, 3000).catch(() => {});
    }
    return this.server.close();
  }
}
