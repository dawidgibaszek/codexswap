import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { importRepositorySkill, importRepositorySkills, importSkill, listSkills } from './skills.mjs';
import path from 'node:path';
import { allowedLoginUrl, identifier, plainPath, profileHome, scanProcesses } from './platform.mjs';
import * as cli from './adapters/cli.mjs';
import * as ide from './adapters/ide.mjs';
import * as desktop from './adapters/desktop.mjs';
import { AppServer, accountKey, accountView, limitEvidence, resetCreditCount, usageState, windowsView, sessionView, workspaceId } from './protocol.mjs';
import { forkSession, readSessionMessages } from './session-transfer.mjs';
import { validSetting } from './store.mjs';
import { recentSessionUsage } from './session-usage.mjs';
import { Chat } from './chat.mjs';

const adapters = { cli, ide, desktop };
const readConflicts = new Set(['login', 'remove', 'deleteSession', 'shareSession', 'closeCodexClients', 'redeemReset']);
const deviceVerificationUrl = 'https://auth.openai.com/codex/device';
const refreshErrors = new Set(['PROFILE_CONFIG_UNSUPPORTED', 'PROFILE_CONFIG_SYNTAX', 'PROFILE_CONFIG_ISOLATION', 'PROFILE_CONFIG_TOO_LARGE',
  'UNEXPECTED_PROFILE_FILE', 'UNSAFE_PATH', 'ACCOUNT_MISMATCH',
  'LOGIN_UNCONFIRMED', 'USAGE_OWNER_MISMATCH', 'CODEX_REQUEST_FAILED', 'CODEX_TIMEOUT', 'CODEX_UNAVAILABLE',
  'CLI_UNSUPPORTED', 'SHARED_CONFIG_UNSUPPORTED']);

function refreshError(error) {
  return refreshErrors.has(error?.message) ? error.message : 'USAGE_UNAVAILABLE';
}

async function mapProfiles(profiles, read) {
  let next = 0;
  await Promise.all(profiles.slice(0, 4).map(async () => {
    while (next < profiles.length) await read(profiles[next++]);
  }));
}

async function readUsage(server, expected) {
  const usage = await server.request('account/rateLimits/read', { excludeResetCreditDetails: true });
  const account = await server.request('account/read', { refreshToken: false });
  if (!expected || accountKey(account) !== expected || (usage?.accountId != null && usage.accountId !== workspaceId(account))) {
    throw new Error('USAGE_OWNER_MISMATCH');
  }
  return { windows: windowsView(usage), evidence: limitEvidence(usage), resetCredits: resetCreditCount(usage), updated: Date.now() };
}

export class Manager extends EventEmitter {
  clients = {};
  detectCli = cli.detect;
  running = {};
  lastScan = null;
  lastSync = null;
  standardUsage = null;
  sessionUsage = [];
  busy = null;
  usageRefresh = null;
  historyReads = new Map();
  backgroundServers = new Set();
  usageRefreshScope = null;
  readRevision = 0;
  login = null;
  #loginUrl = null;
  timer = null;
  servers = new Set();
  retries = new Map();
  sessions = new Map();
  chats = new Map();
  monitoringStopped = false;
  nextCycle = 0;
  canceled = false;
  constructor(store, root, system) {
    super();
    this.store = store;
    this.root = root;
    this.system = system;
    this.lastSync = this.store.readSetting('lastSync') ?? null;
  }

  view() {
    const clients = Object.entries(adapters).map(([key]) => {
      const { detected = null, version = null, supported = false, extension = null } = this.clients[key] ?? {};
      return { key, detected, version, supported, extension, running: this.running[key] ?? null };
    });
    const profiles = this.store.profiles.map((profile) => ({ ...profile, running: !!this.store.pid(profile.id),
      resetPending: profile.auth === 'signedIn' && !!this.store.resetAttempt(this.store.identity(profile.id)) }));
    let standardUsage = this.standardUsage;
    if (standardUsage?.identity) {
      const { identity, evidence, ...reading } = standardUsage;
      const match = profiles.find((profile) => this.store.identity(profile.id) === identity);
      standardUsage = { ...reading, profileId: match?.id ?? null, blockedScopes: evidence.blockedScopes,
        resetPending: !!this.store.resetAttempt(identity),
        state: usageState(reading.windows, reading.updated, Date.now(), evidence) };
    }
    return { profiles, clients, settings: this.store.settings, selected: this.store.selected, cliProfile: this.store.cliProfile,
      standardUsage, sessionUsage: this.sessionUsage.filter((w) => w.reset > Date.now()),
      lastScan: this.lastScan, lastSync: this.lastSync, busy: this.busy, refreshingUsage: !!this.usageRefresh, login: this.login,
      activity: this.store.activity(), security: this.security ?? null };
  }

  change() { this.emit('change', this.view()); }

  async exclusive(kind, callback) {
    if (this.busy) throw new Error('BUSY');
    const interruptsReads = readConflicts.has(kind);
    if (interruptsReads) this.readRevision++;
    this.busy = kind;
    this.change();
    try {
      if (interruptsReads && this.backgroundServers.size) {
        await Promise.all([...this.backgroundServers].map((server) => server.close()));
      }
      return await callback();
    }
    catch (error) { this.store.log('operationFailed'); throw error; }
    finally { this.busy = null; this.change(); }
  }

  async scan() {
    const previous = this.clients;
    const [running, entries] = await Promise.all([scanProcesses(),
      Promise.all(Object.entries(adapters).map(async ([key, adapter]) => [key,
        await (key === 'cli' ? this.detectCli() : adapter.detect())]))]);
    this.clients = Object.fromEntries(entries);
    this.running = running;
    this.lastScan = Date.now();
    for (const [key, item] of entries) {
      if (item.detected && !previous[key]?.detected) this.store.log('clientDetected');
      if (item.detected === false && previous[key]?.detected) this.store.log('clientLost');
    }
    this.store.log('diagnostics');
  }

  get bin() {
    if (!this.clients.cli?.supported) throw new Error('CLI_UNSUPPORTED');
    return this.clients.cli.bin;
  }

  async resolveCliForLaunch() {
    // The Windows installer can retarget its launcher while the manager is running.
    this.clients.cli = await this.detectCli();
    if (!this.clients.cli.detected) throw new Error('CLIENT_MISSING');
    return this.bin;
  }

  async rpc(id, callback, allowRunning = false, options) {
    this.store.profile(id);
    if (!allowRunning && this.store.pid(id)) throw new Error('SESSION_ACTIVE');
    const home = await profileHome(this.root, id);
    return this.withServer(home, callback, options);
  }

  async withServer(home, callback, options) {
    const background = options?.current;
    if (background && !background()) throw new Error('CODEX_UNAVAILABLE');
    const server = new AppServer(this.bin, home, options);
    this.servers.add(server);
    if (background) this.backgroundServers.add(server);
    try { await server.init(); return await callback(server); }
    finally {
      await server.close();
      this.servers.delete(server);
      this.backgroundServers.delete(server);
    }
  }

  async checkLogin(server, id, justSignedIn = false, current = () => true) {
    const response = await server.request('account/read', { refreshToken: false });
    if (!current()) return 'unknown';
    const previous = this.store.profile(id);
    const account = accountView(response);
    if (account.auth === 'signedIn') {
      const identity = accountKey(response);
      const bound = this.store.identity(id);
      if (!identity) {
        this.store.clearUsage(id);
        throw new Error('LOGIN_UNCONFIRMED');
      }
      // Old profiles had no stored workspace ID. Use their verified metadata or an explicit private re-login.
      const sameSavedAccount = previous.auth === 'signedIn' && previous.email === account.email && previous.plan === account.plan;
      const migrate = !previous.workspaceId && (sameSavedAccount || justSignedIn) && bound === accountKey(response, true);
      if ((!bound && previous.workspaceId && previous.workspaceId !== workspaceId(response)) || (bound && bound !== identity && !migrate)) {
        this.store.invalidate(id);
        if (justSignedIn) await server.request('account/logout').catch(() => {});
        throw new Error('ACCOUNT_MISMATCH');
      }
      if (identity !== bound) this.store.bindIdentity(id, identity, bound);
    }
    if (account.auth === 'signedOut' && ['signedIn', 'reauth'].includes(previous.auth)) {
      account.auth = 'reauth';
      if (previous.auth === 'signedIn') {
        this.store.log('authRequired');
        if (this.store.readSetting('noticeAuth')) this.deliverNotice('authRequired', id);
      }
    }
    this.store.applyAccount(id, account, Date.now(), workspaceId(response));
    return account.auth;
  }

  async signIn(id, mode) {
    return this.loginOperation(() => this.rpc(id, async (server) => {
      if (this.canceled) return;
      const attempts = new Set(this.store.readSetting('loginAttempts') ?? []);
      attempts.add(id);
      this.store.setting('loginAttempts', [...attempts]);
      this.store.invalidate(id);
      this.sessions.delete(id);
      if (!await this.startLogin(server, id, 'profile', mode)) return;
      if (await this.checkLogin(server, id, true) !== 'signedIn') throw new Error('LOGIN_UNCONFIRMED');
      this.store.log('loginCompleted');
      return true;
    }, false, { requiredWorkspace: this.store.profile(id).workspaceId }));
  }

  loginOperation(callback) {
    return this.exclusive('login', async () => {
      this.canceled = false;
      try { return await callback(); }
      finally {
        this.cancelLogin = null;
        this.login = null;
        this.#loginUrl = null;
      }
    });
  }

  async useLoginLink(copyLink) {
    const attempt = this.login;
    if (copyLink) this.system.copyText(this.#loginUrl);
    else await this.system.openLogin(this.#loginUrl);
    if (attempt && this.login === attempt && !this.canceled) {
      attempt.stage = copyLink ? 'copied' : 'browser';
      this.change();
    }
    return true;
  }

  async startLogin(server, id, target, mode = 'browser') {
    if (this.canceled) return false;
    this.login = { profile: id, stage: 'starting', target };
    this.change();
    const events = new Map();
    let complete;
    const completed = new Promise((resolve) => { complete = resolve; });
    server.once('closed', () => complete(null));
    let loginId;
    server.on('login', (event) => {
      if (typeof event?.loginId !== 'string') return;
      if (loginId === event.loginId) complete(event.success === true);
      else if (events.size < 8) events.set(event.loginId, event.success === true);
    });
    const device = mode === 'device';
    const type = device ? 'chatgptDeviceCode' : 'chatgpt';
    const result = await server.request('account/login/start', { type }).catch((error) => {
      if (device && error.message === 'CODEX_REQUEST_FAILED') throw new Error('LOGIN_DEVICE_FAILED');
      throw error;
    });
    if (result?.type !== type || typeof result.loginId !== 'string' || !result.loginId ||
        (device ? result.verificationUrl !== deviceVerificationUrl || typeof result.userCode !== 'string' ||
          !/^[A-Za-z0-9-]{4,32}$/.test(result.userCode) : !allowedLoginUrl(result.authUrl))) {
      throw new Error('LOGIN_RESPONSE_INVALID');
    }
    loginId = result.loginId;
    this.cancelLogin = () => complete(null);
    if (this.canceled) complete(null);
    else {
      if (device) {
        this.login = { profile: id, stage: 'device', target, device: { code: result.userCode, url: result.verificationUrl } };
        this.change();
      } else {
        this.#loginUrl = result.authUrl;
        await this.useLoginLink(mode === 'copy');
      }
      if (events.has(loginId)) complete(events.get(loginId));
    }
    const timer = setTimeout(() => complete(null), device ? 15 * 60_000 : 240_000);
    let success;
    try { success = await completed; } finally { clearTimeout(timer); }
    this.#loginUrl = null;
    if (success === null) {
      await server.request('account/login/cancel', { loginId }, 3000).catch(() => {});
      if (!this.canceled) throw new Error('LOGIN_TIMEOUT');
      this.store.log('loginCanceled');
      return false;
    }
    if (!success) throw new Error(device ? 'LOGIN_DEVICE_FAILED' : 'LOGIN_FAILED');
    this.login = { profile: id, stage: 'verifying', target };
    this.change();
    return true;
  }

  async requireSharedClientsClosed(ignorePid) {
    const running = await scanProcesses(ignorePid);
    const clients = Object.keys(adapters);
    if (clients.some((key) => running[key] == null)) throw new Error('SHARED_PROCESS_SCAN_FAILED');
    const blockingClients = clients.filter((key) => running[key]);
    if (blockingClients.length) throw Object.assign(new Error('SHARED_CLIENTS_RUNNING'), { blockingClients });
  }

  async closeCodexClients() {
    if (!await this.system.confirmCloseClients()) return false;
    this.running = await this.system.closeCodexClients();
    const clients = Object.keys(adapters);
    if (clients.some((key) => this.running[key] == null)) throw new Error('SHARED_PROCESS_SCAN_FAILED');
    const blockingClients = clients.filter((key) => this.running[key]);
    if (blockingClients.length) throw Object.assign(new Error('CLOSE_CLIENTS_INCOMPLETE'), { blockingClients });
    return true;
  }

  async requireIdeClosed() {
    const { ide: running } = await scanProcesses();
    if (running == null) throw new Error('SHARED_PROCESS_SCAN_FAILED');
    if (running) throw new Error('IDE_ALREADY_RUNNING');
  }

  async workspaceSession(server, current, profile, expected) {
    if (!current?.userId || accountKey({ ...current, workspaceRouting: { chatgptAccountId: profile.workspaceId } }) !== expected) return null;
    try {
      const list = await server.request('accountSession/list', { refreshWorkspaceMetadata: true });
      const session = list.sessions?.find((item) => item.isActive && item.sessionId && item.sessionId === list.activeSessionId && item.userId === current.userId);
      return session?.workspaces?.some((item) => item.accountId === profile.workspaceId) ? session.sessionId : null;
    } catch (error) {
      if (error.message !== 'CODEX_REQUEST_FAILED') throw error;
      return null;
    }
  }

  async selectWorkspace(server, sessionId, profile, expected) {
    if (!sessionId) return false;
    try {
      await this.requireSharedClientsClosed(server.pid);
      await server.request('accountSession/switch', {
        sessionId, accountId: profile.workspaceId, allowBrowserLogin: false,
      });
    } catch (error) {
      if (error.message !== 'CODEX_REQUEST_FAILED') throw error;
      // Membership lookup or a workspace needing SSO can require browser sign-in.
    }
    return accountKey(await server.request('account/read', { refreshToken: false })) === expected;
  }

  async saveKeyringSetting(server, home, settings) {
    try {
      const result = await server.request('config/value/write', {
        keyPath: 'cli_auth_credentials_store', value: 'keyring',
        mergeStrategy: 'replace', expectedVersion: settings.version,
      });
      if (result?.status !== 'ok' || !(await cli.sharedStoreConfig(server, home)).keyring) throw new Error('SHARED_CONFIG_SAVE_FAILED');
    } catch { throw new Error('SHARED_CONFIG_SAVE_FAILED'); }
  }

  async applySharedLogin(id, { allowBrowser = false, afterVerified } = {}) {
    return this.loginOperation(async () => {
      await this.rpc(id, async (server) => {
        if (await this.checkLogin(server, id) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
      }, true);
      const profile = this.store.profile(id);
      const expected = this.store.identity(id);
      const home = await cli.sharedCliHome(this.root);
      const applied = await this.withServer(home, async (server) => {
        const settings = await cli.sharedStoreConfig(server, home);
        const readAccount = () => server.request('account/read', { refreshToken: false });
        const current = await readAccount();
        const matches = accountKey(current) === expected;
        if (matches && settings.keyring) return 'keyring';
        if (!settings.keyring && !matches) {
          const configuredMatch = await this.withServer(home, async (configured) => {
            await cli.sharedStoreConfig(configured, home, false);
            return accountKey(await configured.request('account/read', { refreshToken: false })) === expected;
          }, { shared: true, useConfiguredStore: true });
          if (configuredMatch) return 'configured';
        }
        const sessionId = matches ? null : await this.workspaceSession(server, current, profile, expected);
        if (!matches && !sessionId && !allowBrowser) throw new Error('SHARED_BROWSER_REQUIRED');
        await this.requireSharedClientsClosed(server.pid);
        if (this.canceled || !await this.system.confirmShared(profile, !settings.keyring, !matches && !sessionId) || this.canceled) return false;
        this.standardUsage = null;
        if (!matches && !await this.selectWorkspace(server, sessionId, profile, expected)) {
          if (!allowBrowser) throw new Error('SHARED_BROWSER_REQUIRED');
          await this.requireSharedClientsClosed(server.pid);
          if (!await this.startLogin(server, id, 'shared')) return false;
          const signedIn = await readAccount();
          if (accountKey(signedIn) !== expected) {
            const signedInSession = await this.workspaceSession(server, signedIn, profile, expected);
            if (!await this.selectWorkspace(server, signedInSession, profile, expected)) throw new Error('SHARED_ACCOUNT_MISMATCH');
          }
        }
        if (!settings.keyring) {
          await this.requireSharedClientsClosed(server.pid);
          await cli.sharedCliHome(this.root);
          await this.saveKeyringSetting(server, home, settings);
        }
        return 'keyring';
      }, { shared: true });
      if (!applied) return false;
      await this.withServer(home, async (server) => {
        const settings = await cli.sharedStoreConfig(server, home, applied === 'keyring');
        const account = await server.request('account/read', { refreshToken: false });
        if ((applied === 'keyring' && !settings.keyring) || accountKey(account) !== expected) {
          throw new Error('SHARED_ACCOUNT_MISMATCH');
        }
      }, { shared: true, useConfiguredStore: true });
      this.store.log('sharedLoginCompleted');
      this.standardUsage = null;
      this.sessions.delete('desktop');
      if (afterVerified) {
        if (this.canceled) return false;
        try { await afterVerified(); }
        catch { throw new Error('OPEN_FAILED'); }
        this.store.log('clientOpened');
      }
      return true;
    });
  }

  async openProfileIde(id, project) {
    const { detected, bin, extension } = this.clients.ide ?? {};
    if (!detected || !extension) throw new Error('IDE_PROFILE_UNSUPPORTED');
    this.store.profile(id);
    const home = await profileHome(this.root, id);
    await this.withServer(home, async (server) => {
      if (await this.checkLogin(server, id) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
      const settings = await cli.sharedStoreConfig(server, home);
      if (!settings.keyring) await this.saveKeyringSetting(server, home, settings);
    });
    await profileHome(this.root, id);
    const expected = this.store.identity(id);
    await this.withServer(home, async (server) => {
      if (!(await cli.sharedStoreConfig(server, home)).keyring ||
          accountKey(await server.request('account/read', { refreshToken: false })) !== expected) throw new Error('ACCOUNT_MISMATCH');
    }, { useConfiguredStore: true });
    await this.requireIdeClosed();
    try { await ide.open(bin, { home, project }); }
    catch { throw new Error('OPEN_FAILED'); }
    this.store.log('clientOpened');
    return true;
  }

  async openProfileDesktop(id, allowBrowser) {
    const client = this.clients.desktop;
    if (!client?.detected) throw new Error('CLIENT_MISSING');
    const home = await cli.sharedCliHome(this.root);
    if (path.relative(home, path.join(homedir(), '.codex')) !== '') throw new Error('DESKTOP_HOME_MISMATCH');
    if ((await scanProcesses()).desktop !== false) throw new Error('DESKTOP_ALREADY_RUNNING');
    return this.applySharedLogin(id, { allowBrowser, afterVerified: () => desktop.open(client.appId) });
  }

  deliverNotice(kind, id) {
    try { void Promise.resolve(this.system.notify?.(kind, this.store.profile(id).name)).catch(() => {}); }
    catch { /* Native notifications are optional; the event is already recorded. */ }
  }

  async refreshStandard(current) {
    const home = await cli.sharedCliHome(this.root, false);
    const [usage] = await Promise.all([this.withServer(home, async (server) => {
      await cli.sharedStoreConfig(server, home, false);
      const account = await server.request('account/read', { refreshToken: false });
      const view = accountView(account);
      if (view.auth !== 'signedIn') return { status: 'signedOut' };
      const identity = accountKey(account);
      const reading = await readUsage(server, identity);
      return { status: 'ready', ...view, identity, workspaceId: workspaceId(account), ...reading };
    }, { shared: true, useConfiguredStore: true, current }), recentSessionUsage(home).then((windows) => {
      if (current()) this.sessionUsage = windows;
    }).catch(() => {})]);
    if (current()) this.standardUsage = usage;
  }

  startRefresh(id, automatic = false, includeStandard = !id) {
    if (readConflicts.has(this.busy)) return { updated: 0, errors: 0 };
    const scope = JSON.stringify([id ?? null, includeStandard]);
    if (this.usageRefresh) {
      if (this.usageRefreshScope === scope) return this.usageRefresh;
      const resume = () => this.startRefresh(id, automatic, includeStandard);
      return this.usageRefresh.then(resume, resume);
    }
    const revision = this.readRevision;
    const reading = this.refresh(id, automatic, () => revision === this.readRevision, includeStandard)
      .finally(() => { this.usageRefresh = null; this.change(); });
    this.usageRefresh = reading;
    this.usageRefreshScope = scope;
    this.change();
    return reading;
  }

  async refresh(id, automatic = false, current = () => true, includeStandard = !id) {
    const ids = id ? [this.store.profile(id).id] : this.store.profiles.map((profile) => profile.id);
    if (ids.length) void this.bin;
    this.monitoringStopped = false;
    let errors = 0;
    let updated = 0;
    const standard = includeStandard && this.refreshStandard(current).then(() => {
      if (current() && this.standardUsage?.status === 'ready') updated++;
    }, (error) => {
      if (!current()) return;
      this.standardUsage = { status: 'error', error: refreshError(error) };
      errors++;
    });
    const active = () => current() && (!automatic || !this.monitoringStopped);
    await mapProfiles(ids, async (profile) => {
      if (!active()) return;
      const retry = this.retries.get(profile);
      if (automatic && retry && Date.now() < retry.until) return;
      try {
        await this.rpc(profile, async (server) => {
          if (!active() || await this.checkLogin(server, profile, false, active) !== 'signedIn') return;
          const reading = await readUsage(server, this.store.identity(profile));
          if (!active()) return;
          this.saveUsage(profile, reading);
          updated++;
        }, true, { current: active });
        if (active()) this.retries.set(profile, { until: Date.now() + 60000, failures: 0 });
      } catch (error) {
        if (!active()) return;
        if (error.message === 'USAGE_OWNER_MISMATCH') this.store.clearUsage(profile);
        errors++;
        const failures = (retry?.failures ?? 0) + 1;
        this.retries.set(profile, { until: Date.now() + Math.min(3600000, 60000 * 2 ** Math.min(failures, 6)), failures });
        this.store.error(profile, refreshError(error));
      }
      if (active()) this.change();
    });
    await standard;
    if (updated) {
      this.lastSync = Date.now();
      this.store.setting('lastSync', this.lastSync);
    }
    if (updated || errors) this.store.log(errors ? 'syncFailed' : 'synced');
    return { updated, errors };
  }

  saveUsage(id, reading) {
    const notice = this.store.usage(id, reading.windows, reading.updated, reading.evidence, reading.resetCredits);
    const setting = { limitNear: 'noticeNear', limitReached: 'noticeReached', limitRenewed: 'noticeReset' }[notice];
    if (setting && this.store.readSetting(setting)) this.deliverNotice(notice, id);
  }

  async redeemReset(id) {
    void this.bin;
    const standard = id === 'standard';
    const target = standard ? this.standardUsage : this.store.profile(id);
    const identity = standard ? target?.identity : this.store.identity(id);
    if (target?.auth !== 'signedIn' || !identity) throw new Error('LOGIN_REQUIRED');
    const pending = this.store.resetAttempt(identity);
    if (!await this.system.confirmResetCredit(target, !!pending)) return false;

    const apply = (reading) => {
      for (const profile of this.store.profiles) {
        if (profile.auth === 'signedIn' && this.store.identity(profile.id) === identity) this.saveUsage(profile.id, reading);
      }
      if (this.standardUsage?.identity === identity) this.standardUsage = { ...this.standardUsage, ...reading };
    };
    const markStale = (code) => {
      for (const profile of this.store.profiles) {
        if (this.store.identity(profile.id) === identity) {
          this.store.clearUsage(profile.id);
          this.store.error(profile.id, code);
        }
      }
      if (this.standardUsage?.identity === identity) {
        this.standardUsage = { ...this.standardUsage, windows: [], evidence: {}, resetCredits: null, updated: 0 };
      }
    };
    const redeem = async (server) => {
      // The backend can change the balance. Verify the workspace and re-read it before redeeming.
      const before = await readUsage(server, identity).catch((error) => {
        if (error.message === 'USAGE_OWNER_MISMATCH') markStale(error.message);
        throw error;
      });
      if (!pending && !(before.resetCredits > 0)) {
        apply(before);
        return { outcome: before.resetCredits === 0 ? 'noCredit' : 'unknownBalance', refreshed: true };
      }
      const idempotencyKey = pending ?? randomUUID();
      this.store.saveResetAttempt(identity, idempotencyKey);
      let outcome;
      try {
        ({ outcome } = await server.request('account/rateLimitResetCredit/consume', { idempotencyKey }));
        if (!['reset', 'alreadyRedeemed', 'nothingToReset', 'noCredit'].includes(outcome)) throw new Error();
      } catch {
        markStale('RESET_RESULT_UNKNOWN');
        throw new Error('RESET_RESULT_UNKNOWN');
      }
      this.store.saveResetAttempt(identity, null);
      if (['reset', 'alreadyRedeemed'].includes(outcome)) this.store.log('resetCreditUsed');
      try {
        apply(await readUsage(server, identity));
        return { outcome, refreshed: true };
      } catch (error) {
        markStale(refreshError(error));
        return { outcome, refreshed: false };
      }
    };
    if (!standard) return this.rpc(id, redeem, true, { requiredWorkspace: target.workspaceId || undefined });
    const home = await cli.sharedCliHome(this.root, false);
    return this.withServer(home, async (server) => {
      await cli.sharedStoreConfig(server, home, false);
      return redeem(server);
    }, { shared: true, useConfiguredStore: true });
  }

  readSessions(id, more) {
    if (readConflicts.has(this.busy)) return this.cachedSessions(id);
    const revision = this.readRevision;
    const key = JSON.stringify([id, more, revision]);
    if (this.historyReads.has(key)) return this.historyReads.get(key);
    const current = () => revision === this.readRevision;
    const pending = this.snapshotSessions(id, more, false, current)
      .catch((error) => {
        if (!current()) return this.cachedSessions(id);
        throw error;
      })
      .finally(() => this.historyReads.delete(key));
    this.historyReads.set(key, pending);
    return pending;
  }

  async snapshotSessions(id, more, verify = false, current = () => true) {
    if (id === 'all') return this.snapshotSharedSessions(more, current);
    this.store.profile(id);
    if (more && !this.sessions.get(id)?.next) return this.sessionList(id);
    await this.rpc(id, async (server) => {
      if (!current()) return;
      if (verify && await this.checkLogin(server, id, false, current) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
      await this.collectSessions(id, server, more, undefined, current, verify);
    }, true, { current });
    return this.sessionList(id);
  }

  async collectSessions(id, server, more, owner, current = () => true, verified = false) {
    const previous = this.sessions.get(id);
    const append = more && previous?.owner === owner && !!previous?.next && (!verified || previous.verified);
    const result = await server.request('thread/list', {
      limit: 25, sortKey: 'updated_at', sortDirection: 'desc', modelProviders: [], currentAccountOnly: true,
      sourceKinds: ['cli', 'vscode', 'exec', 'appServer'],
      ...(append ? { cursor: previous.next } : {}),
    });
    if (!Array.isArray(result?.data)) throw new Error('CODEX_REQUEST_FAILED');
    const received = sessionView(result);
    const combined = append ? [...previous.items, ...received] : received;
    const items = [...new Map(combined.map((item) => [item.id, item])).values()];
    const next = typeof result?.nextCursor === 'string' && result.nextCursor.length <= 8192
      && (!append || previous.next !== result.nextCursor) ? result.nextCursor : null;
    if (current()) this.sessions.set(id, { items, next, owner, verified });
  }

  async withDesktopHistory(target, callback, current) {
    const home = await cli.sharedCliHome(this.root, false);
    if (path.relative(home, path.join(homedir(), '.codex')) !== '') throw new Error('DESKTOP_HOME_MISMATCH');
    return this.withServer(home, async (server) => {
      await cli.sharedStoreConfig(server, home, false);
      const identity = accountKey(await server.request('account/read', { refreshToken: false }));
      const owner = target ?? this.store.profiles.find((profile) => profile.auth === 'signedIn' && this.store.identity(profile.id) === identity)?.id;
      if (!identity || !owner || this.store.identity(owner) !== identity) throw new Error('DESKTOP_ACCOUNT_MISMATCH');
      return callback(server, home, owner);
    }, { shared: true, useConfiguredStore: true, current });
  }

  async snapshotSharedSessions(more, current) {
    const profiles = this.store.profiles.filter((profile) => profile.auth === 'signedIn');
    const unavailable = [];
    const desktopRead = this.clients.desktop?.detected && this.withDesktopHistory(undefined, (server, _home, owner) => {
      const previous = this.sessions.get('desktop');
      if (more && previous?.owner === owner && !previous.next) return;
      return this.collectSessions('desktop', server, more, owner, current);
    }, current).catch(() => { if (current()) this.sessions.delete('desktop'); });

    await mapProfiles(profiles, async ({ id }) => {
      if (!current()) return;
      try {
        await this.snapshotSessions(id, more && this.sessions.get(id)?.verified === true, true, current);
      } catch (error) {
        if (!current()) return;
        const code = error?.message;
        // Keep old pages for transient errors, but discard data when account ownership cannot be confirmed.
        if (['LOGIN_REQUIRED', 'LOGIN_UNCONFIRMED', 'ACCOUNT_MISMATCH'].includes(code)) this.sessions.delete(id);
        unavailable.push({ id, error: refreshErrors.has(code) || code === 'LOGIN_REQUIRED' ? code : 'CODEX_REQUEST_FAILED' });
      }
    });
    await desktopRead;
    return this.cachedSessions('all', unavailable);
  }

  cachedSessions(id, unavailable = []) {
    if (id !== 'all') {
      this.store.profile(id);
      return this.sessionList(id);
    }
    const signedIn = this.store.profiles.filter((profile) => profile.auth === 'signedIn').map(({ id }) => id);
    const sources = signedIn.filter((id) => this.sessions.get(id)?.verified);
    const owner = this.sessions.get('desktop')?.owner;
    if (this.clients.desktop?.detected && signedIn.includes(owner)) sources.push('desktop');
    const pages = sources.map((source) => [source, this.sessionList(source)]);
    const groups = this.store.sessionGroups();
    const rows = pages.flatMap(([source, page]) => page.items.map((item) => ({ ...item, source })))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const seen = new Set();
    const items = rows.filter((item) => {
      const key = item.source + '/' + item.id;
      const group = groups.get(key) ?? key;
      if (seen.has(group)) return false;
      seen.add(group);
      return true;
    });
    return { items, more: pages.some(([, page]) => page.more), unavailable };
  }

  sessionList(id) {
    const favorites = this.store.favorites(id);
    const { items = [], next = null } = this.sessions.get(id) ?? {};
    return { items: items.map(({ resumeId, ...item }) => ({ ...item, canResume: !!resumeId, favorite: favorites.has(item.id) })), more: !!next };
  }

  async deleteSession(id, thread) {
    if (!identifier.test(thread)) throw new Error('INVALID_INPUT');
    const history = this.sessions.get(id);
    const item = history?.items.find((entry) => entry.id === thread);
    if (!item || (id === 'desktop' && !history.owner)) throw new Error('SESSION_MISSING');
    if (item.status === 'active' || this.findChat(id, thread) || (id !== 'desktop' && this.store.pid(id))) {
      throw new Error('SESSION_DELETE_ACTIVE');
    }
    if (!await this.system.confirmDeleteSession(item, id === 'desktop' ? 'Codex Desktop' : this.store.profile(id).name)) return false;

    const remove = async (server) => {
      const { thread: current } = await server.request('thread/read', { threadId: thread, includeTurns: false });
      if (current?.id !== thread) throw new Error('SESSION_MISSING');
      if (current.status?.type === 'active') throw new Error('SESSION_DELETE_ACTIVE');
      await server.request('thread/delete', { threadId: thread }, 30000);
    };
    if (id === 'desktop') {
      await this.withDesktopHistory(history.owner, async (server) => {
        await this.requireSharedClientsClosed(server.pid);
        await remove(server);
      });
    } else {
      await this.rpc(id, async (server) => {
        if (await this.checkLogin(server, id) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
        await remove(server);
      });
    }
    this.sessions.delete(id);
    this.store.removeSessionReferences(id, thread);
    return true;
  }

  async shareSession(id, target, thread, client = 'cli') {
    if (!identifier.test(thread) || (client !== 'chat' && !Object.hasOwn(adapters, client))) throw new Error('INVALID_INPUT');
    if (this.store.profile(target).auth !== 'signedIn') throw new Error('LOGIN_REQUIRED');
    if (['cli', 'chat'].includes(client) && this.store.pid(target)) throw new Error('SESSION_ACTIVE');
    if (client === 'cli' && this.findChat(target)) throw new Error('CHAT_OPEN');
    if (client === 'desktop' && !this.clients.desktop?.detected) throw new Error('CLIENT_MISSING');
    if (client === 'ide' && !this.clients.ide?.extension) throw new Error('IDE_PROFILE_UNSUPPORTED');
    const source = this.sessions.get(id);
    const session = source?.items.find((item) => item.id === thread);
    if (!session || (id === 'desktop' && !source.owner)) throw new Error('SESSION_MISSING');
    if (session.status === 'active' || this.findChat(id, thread)?.running) throw new Error('SESSION_ACTIVE');
    if (client === 'ide') await this.requireIdeClosed();
    const project = await plainPath(await realpath(session.cwd), true);
    const destination = client === 'desktop' ? 'desktop' : target;
    const copied = id !== destination;
    let openId = session.id;
    if (copied) {
      if (client === 'cli' || client === 'chat') await this.resolveCliForLaunch();
      const messages = id === 'desktop'
        ? await this.withDesktopHistory(source.owner, (server) => readSessionMessages(server, thread))
        : await this.rpc(id, async (server) => {
          if (await this.checkLogin(server, id) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
          return readSessionMessages(server, thread);
        }, true);
      const save = (server, home) => forkSession(server, home, project, messages, session.name);
      if (client === 'desktop') {
        openId = await this.withDesktopHistory(target, save);
      } else {
        const home = await profileHome(this.root, target);
        openId = await this.rpc(target, async (server) => {
          if (await this.checkLogin(server, target) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
          return save(server, home);
        });
      }
      this.store.linkSessionCopy(id, thread, destination, openId);
      this.sessions.delete(destination);
    } else if (client === 'desktop') {
      if (source.owner !== target) throw new Error('DESKTOP_ACCOUNT_MISMATCH');
      await this.withDesktopHistory(target, () => {});
    }
    try {
      if (client === 'chat') return await this.openChat(target, project, openId, session.name);
      if (client === 'desktop') await this.system.openDesktopThread(openId);
      else if (client === 'ide') await this.openProfileIde(target, project);
      else {
        const resumeId = copied ? openId : session.resumeId;
        if (!resumeId) throw new Error('SESSION_MISSING');
        await this.openCliSession(target, project, resumeId);
      }
    } catch (error) {
      if (copied && ['OPEN_FAILED', 'IDE_ALREADY_RUNNING', 'SESSION_ACTIVE', 'ENOENT', 'EACCES'].includes(error.code ?? error.message)) {
        throw new Error('SESSION_TRANSFERRED_OPEN_FAILED');
      }
      throw error;
    }
    return true;
  }

  findChat(profile, thread) {
    return [...this.chats.values()].find((chat) => !chat.disconnected &&
      chat.profile === profile && (thread === undefined || chat.thread === thread));
  }

  async openChat(profile, project, thread, title) {
    const account = this.store.profile(profile);
    if (account.auth !== 'signedIn') throw new Error('LOGIN_REQUIRED');
    const existing = thread && this.findChat(profile, thread);
    if (existing) return existing.snapshot();
    if (this.store.pid(profile)) throw new Error('SESSION_ACTIVE');
    if (!project && thread !== undefined) {
      if (typeof thread !== 'string' || !identifier.test(thread)) throw new Error('INVALID_INPUT');
      const item = this.sessions.get(profile)?.items.find(({ id }) => id === thread);
      if (!item) throw new Error('SESSION_MISSING');
      if (item.status === 'active') throw new Error('SESSION_ACTIVE');
      ({ cwd: project, name: title } = item);
    }
    if (!project) project = await this.system.chooseDirectory();
    if (!project) return false;
    project = await plainPath(await realpath(project), true);
    const home = await profileHome(this.root, profile);
    const bin = await this.resolveCliForLaunch();
    const server = new AppServer(bin, home, { requiredWorkspace: account.workspaceId || undefined });
    this.servers.add(server);
    server.once('closed', () => this.servers.delete(server));
    const verify = async () => {
      if (await this.checkLogin(server, profile) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
    };
    const chat = new Chat({
      server, profile, account: account.name, project, title, thread, verify,
      publish: (snapshot) => this.emit('chat', snapshot),
    });
    try {
      await server.init();
      await verify();
      const snapshot = await chat.open();
      this.chats.set(chat.id, chat);
      this.store.log(thread ? 'sessionResumed' : 'clientOpened');
      return snapshot;
    } catch (error) {
      await chat.close();
      throw error;
    }
  }

  async runChat(action, { id, value }) {
    if (action === 'chatList') return [...this.chats.values()].map((chat) => chat.snapshot());
    const chat = this.chats.get(id);
    if (!chat) throw new Error('SESSION_MISSING');
    if (action === 'chatSend') return chat.send(value);
    if (action === 'chatModels') return chat.loadModels();
    if (action === 'chatSelectModel') return chat.selectModel(value);
    if (action === 'chatInterrupt') return chat.interrupt();
    if (action === 'chatOlder') return chat.cursor ? chat.loadHistory() : chat.snapshot();
    if (action === 'chatAccept' || action === 'chatDecline') return chat.decide(value, action === 'chatAccept');
    if (action === 'chatClose') {
      if (chat.closing) return false;
      await chat.close(true);
      this.chats.delete(id);
      this.sessions.delete(chat.profile);
      return true;
    }
    throw new Error('INVALID_INPUT');
  }

  async openClient(key, id, thread) {
    if (!Object.hasOwn(adapters, key)) throw new Error('INVALID_INPUT');
    if (key !== 'cli') {
      const item = this.clients[key];
      if (!item?.detected) throw new Error('CLIENT_MISSING');
      return adapters[key].open(item.bin ?? item.appId);
    }
    const profile = id ?? this.store.cliProfile;
    this.store.profile(profile);
    if (thread !== undefined && this.store.pid(profile)) throw new Error('SESSION_ACTIVE');
    let cwd, resumeId;
    if (thread !== undefined) {
      if (typeof thread !== 'string' || !identifier.test(thread)) throw new Error('INVALID_INPUT');
      const item = this.sessions.get(profile)?.items.find((item) => item.id === thread);
      if (!item?.resumeId) throw new Error('SESSION_MISSING');
      if (item.status === 'active') throw new Error('SESSION_ACTIVE');
      ({ cwd, resumeId } = item);
    } else cwd = await this.system.chooseDirectory();
    if (!cwd) return false;
    return this.openCliSession(profile, cwd, resumeId);
  }

  async openCliSession(profile, cwd, resumeId) {
    if (this.findChat(profile)) throw new Error('CHAT_OPEN');
    const project = await plainPath(await realpath(cwd), true);
    const bin = await this.resolveCliForLaunch();
    await this.rpc(profile, async (server) => {
      if (await this.checkLogin(server, profile) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
    }, !resumeId);
    const home = await profileHome(this.root, profile);
    const pid = await adapters.cli.open(bin, home, await plainPath(project, true), resumeId);
    this.store.lease(profile, pid);
    this.store.log(resumeId ? 'sessionResumed' : 'clientOpened');
    return true;
  }

  startMonitoring() {
    this.timer = setInterval(() => {
      const now = Date.now();
      const settings = this.store.settings;
      if (this.store.prune(now)) this.change();
      if (this.busy || this.usageRefresh || !settings.monitoring || now < this.nextCycle) return;
      this.nextCycle = now + settings.frequency * 1000;
      this.startRefresh(null, true).catch(() => {});
    }, 15000);
    this.timer.unref();
  }

  stop() {
    clearInterval(this.timer);
    this.readRevision++;
    for (const chat of this.chats.values()) chat.close();
    for (const server of this.servers) server.close();
  }

  async run(action, data = {}) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('INVALID_INPUT');
    const entries = Object.entries(data);
    if (entries.length > 10 || entries.some(([field, item]) => item !== undefined &&
      !['string', 'number', 'boolean'].includes(typeof item) || typeof item === 'string' &&
      item.length > (action === 'chatSend' && field === 'value' ? 32000 : 1024))) {
      throw new Error('INVALID_INPUT');
    }
    const { id, target, key, value, thread } = data;
    if (['chatList', 'chatSend', 'chatModels', 'chatSelectModel', 'chatInterrupt', 'chatOlder', 'chatAccept', 'chatDecline', 'chatClose'].includes(action)) {
      return this.runChat(action, data);
    }
    if (action === 'snapshot') return this.view();
    if (action === 'cancelLogin') {
      if (this.busy === 'login') { this.canceled = true; this.cancelLogin?.(); }
      return;
    }
    if (action === 'copyDeviceLogin') {
      const device = this.login?.device;
      if (this.canceled || this.login?.profile !== id || !device || !['code', 'url'].includes(key)) {
        throw new Error('INVALID_INPUT');
      }
      this.system.copyText(device[key]);
      return true;
    }
    if (action === 'pause') {
      this.monitoringStopped = true;
      this.store.setting('monitoring', false);
      this.store.log('settingsChanged');
      this.change();
      return;
    }
    const skillsHome = async (create, profileId = id) => {
      if (profileId === undefined) return cli.sharedCliHome(this.root, create);
      return profileHome(this.root, this.store.profile(profileId).id, { checkConfig: false });
    };
    if (action === 'refresh') return this.startRefresh(id);
    if (action === 'sessionsCached') return this.cachedSessions(id);
    if (action === 'sessions') return this.readSessions(id, value === true);
    if (action === 'testNotification') return this.system.notify('test');
    if (action === 'listAllSkills') {
      const folders = [{ id: undefined, name: null }, ...this.store.profiles];
      const results = [];
      await mapProfiles(folders, async ({ id, name }) => {
        try {
          const home = id === undefined ? await cli.sharedCliHome(this.root, false) : await skillsHome(false, id);
          results.push({ id, name, items: await listSkills(home) });
        } catch (error) {
          results.push({ id, name, items: error.code === 'ENOENT' ? [] : null });
        }
      });
      return folders.map(({ id }) => results.find((folder) => folder.id === id));
    }
    if (action === 'checkUpdate') return this.system.checkUpdate();
    if (action === 'listSkills') {
      try { return await listSkills(await skillsHome(false)); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    }
    const repositorySkills = async (folder) => folder
      ? { folder, items: await listSkills(await plainPath(folder, true), true) } : null;
    if (action === 'listRepositorySkills') return repositorySkills(this.store.readSetting('skillsRepository'));
    const actions = {
      redeemReset: () => this.redeemReset(id),
      chooseSkillsRepository: async () => {
        const folder = await this.system.chooseDirectory();
        if (!folder) return null;
        const result = await repositorySkills(folder);
        this.store.setting('skillsRepository', folder);
        return result;
      },
      importRepositorySkill: async () => {
        const folder = this.store.readSetting('skillsRepository');
        if (!folder) throw new Error('INVALID_INPUT');
        return importRepositorySkill(await skillsHome(true), folder, value);
      },
      importRepositorySkills: async () => {
        const folder = this.store.readSetting('skillsRepository');
        if (!folder) throw new Error('INVALID_INPUT');
        return importRepositorySkills(await skillsHome(true), await plainPath(folder, true));
      },
      importSkill: async () => importSkill(await skillsHome(true), value),
      installUpdate: () => this.system.installUpdate(),
      scan: () => this.scan(),
      security: async () => {
        this.security = await this.system.check();
        this.store.log('securityChecked');
      },
      add: () => this.store.add(data),
      edit: () => this.store.edit(id, data),
      move: () => this.store.move(id, target),
      select: async () => {
        if (this.store.profile(id).auth !== 'signedIn') throw new Error('LOGIN_REQUIRED');
        this.store.select(id);
        return true;
      },
      assignCli: async () => {
        if (this.store.readSetting('mode') !== 'independent') throw new Error('INVALID_INPUT');
        if (id === '') { this.store.setting('cliAssigned', null); return; }
        this.store.profile(id);
        if (!this.store.pid(id)) await this.rpc(id, async (server) => {
          if (await this.checkLogin(server, id) !== 'signedIn') throw new Error('LOGIN_REQUIRED');
        });
        this.store.setting('cliAssigned', id);
        this.store.log('cliAssigned');
      },
      remove: async () => {
        const row = this.store.profile(id);
        if (this.findChat(id)) throw new Error('CHAT_OPEN');
        if (this.store.pid(id)) throw new Error('SESSION_ACTIVE');
        // A profile that has never attempted login has no credential entry.
        const attempts = this.store.readSetting('loginAttempts') ?? [];
        if (row.checked || row.auth !== 'unknown' || attempts.includes(id)) {
          await this.rpc(id, (server) => server.request('account/logout'));
        }
        this.store.remove(id);
        this.store.setting('loginAttempts', attempts.filter((item) => item !== id));
        this.sessions.delete(id);
        this.retries.delete(id);
      },
      open: () => this.openClient(key, id, thread),
      chatOpen: () => this.openChat(id, undefined, thread),
      openProfileIde: () => this.openProfileIde(id),
      closeCodexClients: () => this.closeCodexClients(),
      openLocalHistory: async () => {
        await adapters.cli.openLocalHistory(await this.resolveCliForLaunch());
        return true;
      },
      deleteSession: () => this.deleteSession(id, thread),
      shareSession: () => this.shareSession(id, target, thread, key),
      folder: async () => {
        const entry = this.sessions.get(id)?.items.find((item) => item.id === thread);
        if (!entry) throw new Error('SESSION_MISSING');
        await this.system.openFolder(await plainPath(await realpath(entry.cwd), true));
      },
      copySession: () => {
        if (!this.sessions.get(id)?.items.some((item) => item.id === thread)) throw new Error('SESSION_MISSING');
        this.system.copyText(thread);
      },
      favorite: () => {
        if (!this.sessions.get(id)?.items.some((item) => item.id === thread)) throw new Error('SESSION_MISSING');
        this.store.favorite(id, thread);
        return this.sessionList(id);
      },
      settings: () => {
        if (!validSetting(key, value)) throw new Error('INVALID_INPUT');
        if (key === 'startup') this.system.startup(value);
        this.store.setting(key, value);
        this.store.log('settingsChanged');
        this.store.prune();
        if (key === 'tray') this.system.tray(value);
      },
      clear: () => this.store.clear(),
      export: () => this.system.exportActivity(this.store.activity()),
    };
    if (action === 'login' || action === 'copyLoginLink' || action === 'deviceLogin') {
      const copyLink = action === 'copyLoginLink';
      if (action !== 'deviceLogin' && this.login?.target === 'profile' && this.login.profile === id && this.#loginUrl && !this.canceled &&
          ['browser', 'copied'].includes(this.login.stage)) return this.useLoginLink(copyLink);
      if (this.busy) throw new Error('BUSY');
      this.store.profile(id);
      if (this.findChat(id)) throw new Error('CHAT_OPEN');
      return this.signIn(id, action === 'deviceLogin' ? 'device' : copyLink ? 'copy' : 'browser');
    }
    if (action === 'sharedLogin' || action === 'openProfileDesktop') {
      const applied = action === 'sharedLogin' ? await this.applySharedLogin(id, { allowBrowser: value === true })
        : await this.openProfileDesktop(id, value === true);
      if (applied) void Promise.resolve(this.startRefresh(id, false, true)).catch(() => {});
      return applied;
    }
    if (!Object.hasOwn(actions, action)) throw new Error('INVALID_INPUT');
    return this.exclusive(action, actions[action]);
  }
}
