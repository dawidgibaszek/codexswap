import { test } from 'node:test';
import { EventEmitter } from 'node:events';
import assert from 'node:assert/strict';
import { access, copyFile, mkdtemp, mkdir, readFile, writeFile, symlink, rm, realpath, utimes } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store, validSetting } from '../desktop/store.mjs';
import { AppServer, accountKey, accountView, limitEvidence, sessionView, usageState, windowsView } from '../desktop/protocol.mjs';
import { readSessionMessages } from '../desktop/session-transfer.mjs';
import { allowedLoginUrl, codexEnvironment, profileHome, runFile, uuid, windowsArgument } from '../desktop/platform.mjs';
import { Manager } from '../desktop/service.mjs';
import { Chat } from '../desktop/chat.mjs';
import { recentSessionUsage } from '../desktop/session-usage.mjs';
import { detect as detectCli, sharedStoreConfig } from '../desktop/adapters/cli.mjs';
import { open as openIde } from '../desktop/adapters/ide.mjs';

const profile = { name: 'Workspace', color: 'teal', avatar: 'W' };
async function temp(t) {
  const root = await mkdtemp(path.join(await realpath(tmpdir()), 'codex-manager-unit-'));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }));
  return root;
}

test('SQLite persists unlimited profiles and orders edits across reopen', async (t) => {
  const file = path.join(await temp(t), 'manager.sqlite');
  const db = new Store(file);
  const ids = Array.from({ length: 10 }, (_, i) => db.add({ ...profile, name: profile.name + i }));
  db.move(ids[0], ids[9]);
  db.edit(ids[4], { ...profile, name: 'Renamed' });
  db.select(ids[2]);
  db.remove(ids[2]);
  assert.throws(() => db.profile('../../outside'), /INVALID_INPUT/);
  assert.throws(() => db.add({ ...profile, name: '\nsecret' }), /INVALID_INPUT/);
  db.db.close();
  const reopened = new Store(file);
  assert.equal(reopened.profiles.length, 9);
  assert.equal(reopened.profiles.at(-1).id, ids[0]);
  assert.equal(reopened.profile(ids[4]).name, 'Renamed');
  assert.equal(reopened.selected, null);
  assert.ok(reopened.activity().every((e) => !('name' in e) && !('email' in e)));
  reopened.db.close();
});

test('failed transaction rolls back metadata before retry', () => {
  const db = new Store(':memory:');
  const id = db.add(profile);
  assert.throws(() => db.transaction(() => { db.select(id); throw new Error('simulated failure'); }));
  assert.equal(db.selected, null);
  db.select(id);
  assert.equal(db.selected, id);
  db.db.close();
});

test('usage reports fresh values, deduplicates reached events and recognizes renewal', () => {
  const db = new Store(':memory:');
  const id = db.add(profile);
  const now = Date.now();
  const window = { key: 'primary', reset: now + 1000000, minutes: 300, used: 100 };
  assert.equal(db.usage(id, [window], now), 'limitReached');
  assert.equal(db.usage(id, [window], now + 1000), null);
  assert.equal(usageState([window], now, now + 1000001), 'stale');
  assert.equal(db.usage(id, [{ ...window, used: 0 }], now + 2000), 'limitRenewed');
  assert.equal(usageState([window], now, now, { allowed: true }), 'reached');
  assert.equal(db.activity().filter((e) => e.kind === 'limitReached').length, 1);
  db.db.close();
});

test('retention caps legacy settings and expires local edits separately from events', () => {
  const store = new Store(':memory:');
  try {
    store.setting('retention', 365);
    assert.equal(store.settings.retention, 7);
    assert.equal(validSetting('retention', 8), false);
    const now = Date.now();
    const insert = store.db.prepare('INSERT INTO activity VALUES (?,?,?)');
    insert.run('new-edit', 'settingsChanged', now - 599000);
    insert.run('old-edit', 'profileEdited', now - 601000);
    insert.run('new-event', 'limitNear', now - 86400000);
    insert.run('old-event', 'limitReached', now - 8 * 86400000);
    assert.equal(store.prune(now), 2);
    assert.deepEqual(store.activity().map((item) => item.id), ['new-edit', 'new-event']);
  } finally {
    store.db.close();
  }
});

test('manual reset verifies ownership and retries an unconfirmed redemption with the original key', async (t) => {
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  const root = await temp(t);
  const id = store.add(profile);
  const duplicate = store.add({ ...profile, name: 'Second profile for the same account' });
  const workspace = 'fixture-workspace';
  const account = { account: { type: 'chatgpt', email: 'fixture@example.com', planType: 'plus' },
    workspaceRouting: { chatgptAccountId: workspace } };
  const identity = accountKey(account);
  for (const profileId of [id, duplicate]) {
    store.bindIdentity(profileId, identity);
    store.applyAccount(profileId, accountView(account), Date.now(), workspace);
  }
  let consent = false;
  let matched = true;
  let charged = false;
  const attempts = [];
  const makeManager = () => {
    const manager = new Manager(store, root, { confirmResetCredit: async ({ name }) => {
      assert.equal(name, profile.name);
      return consent;
    } });
    manager.clients.cli = { supported: true, bin: 'fixture' };
    manager.rpc = async (_id, callback, allowRunning, options) => {
      assert.equal(allowRunning, true);
      assert.equal(options.requiredWorkspace, workspace);
      return callback({ request: async (method, params) => {
        if (method === 'account/read') return matched ? account : { ...account, workspaceRouting: { chatgptAccountId: 'wrong' } };
        if (method === 'account/rateLimits/read') return { accountId: workspace,
          rateLimitResetCredits: { availableCount: charged ? 0 : 1 },
          rateLimits: { primary: { usedPercent: charged ? 0 : 100 } } };
        assert.equal(method, 'account/rateLimitResetCredit/consume');
        assert.match(params.idempotencyKey, uuid);
        attempts.push(params.idempotencyKey);
        if (charged) return { outcome: 'alreadyRedeemed' };
        charged = true;
        throw new Error('CODEX_TIMEOUT');
      } });
    };
    return manager;
  };
  const manager = makeManager();
  assert.equal(await manager.run('redeemReset', { id }), false);
  consent = true;
  matched = false;
  await assert.rejects(manager.run('redeemReset', { id }), /USAGE_OWNER_MISMATCH/);
  assert.deepEqual(attempts, []);
  matched = true;
  await assert.rejects(manager.run('redeemReset', { id }), /RESET_RESULT_UNKNOWN/);
  assert.ok(manager.view().profiles.every((p) => p.resetPending));
  const reopened = makeManager();
  assert.deepEqual(await reopened.run('redeemReset', { id }), { outcome: 'alreadyRedeemed', refreshed: true });
  assert.deepEqual(attempts, [attempts[0], attempts[0]]);
  assert.ok(reopened.view().profiles.every((p) => p.resetCredits === 0 && !p.resetPending && p.windows[0].used === 0));
  assert.deepEqual(await reopened.run('redeemReset', { id }), { outcome: 'noCredit', refreshed: true });
  assert.equal(attempts.length, 2);
});

test('usage refresh and shared history leave settings available while a profile is slow', async (t) => {
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  const manager = new Manager(store, await temp(t), {});
  manager.clients.cli = { supported: true, bin: 'fixture' };
  const slowId = store.add(profile);
  const fastId = store.add({ ...profile, name: 'Other' });
  const account = { account: { type: 'chatgpt', email: 'synthetic@example.com', planType: 'plus' },
    workspaceRouting: { chatgptAccountId: 'fixture-workspace' } };
  for (const id of [slowId, fastId]) store.applyAccount(id, accountView(account), Date.now(), 'fixture-workspace');
  const slow = Promise.withResolvers();
  const started = Promise.withResolvers();
  const thread = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
  manager.rpc = async (id, callback) => callback({ request: async (method) => {
    if (method === 'account/read') {
      if (id === slowId) {
        started.resolve();
        await slow.promise;
      }
      return account;
    }
    if (method === 'thread/list') return { data: id === fastId ? [{ id: thread, cwd: 'C:/Fixture', updatedAt: 100 }] : [] };
    return { rateLimits: { primary: { usedPercent: 50 } } };
  } });
  const usage = manager.run('refresh', { id: slowId });
  const history = manager.run('sessions', { id: 'all' });
  try {
    await started.promise;
    assert.equal(manager.view().refreshingUsage, true);
    await manager.run('settings', { key: 'theme', value: 'light' });
    assert.equal(store.settings.theme, 'light');
    assert.deepEqual((await manager.run('sessionsCached', { id: 'all' })).items.map(({ id }) => id), [thread]);
  } finally {
    slow.resolve();
    await Promise.all([usage, history]);
  }
  assert.equal(manager.view().refreshingUsage, false);
});

test('strict profile isolation blocks redirects and unexpected authentication files', async (t) => {
  const root = await temp(t);
  const id = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
  const other = 'fab2ad52-8dae-450a-9df4-6294ddca3f6c';
  await assert.rejects(profileHome(root, '../outside'), /INVALID_INPUT/);
  const home = await profileHome(root, id);
  await writeFile(path.join(home, 'auth.json'), 'synthetic secret');
  await assert.rejects(profileHome(root, id), /UNEXPECTED_PROFILE_FILE/);
  const target = await mkdir(path.join(root, 'target'), { recursive: true });
  await symlink(target, path.join(root, other), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(profileHome(root, other), /UNSAFE_PATH/);
});

test('managed config supports new Codex preferences and preserves account isolation', async (t) => {
  const root = await temp(t);
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  const manager = new Manager(store, root, {});
  manager.clients.cli = { supported: true, bin: 'fixture' };
  const id = store.add(profile);
  const file = path.join(await profileHome(root, id), 'config.toml');
  const account = { account: { type: 'chatgpt', email: 'user@example.com', planType: 'team' },
    workspaceRouting: { chatgptAccountId: 'test-workspace' } };
  let calls = 0;
  manager.withServer = async (_home, fn) => {
    calls++;
    return fn({ request: async (method) => method === 'account/read' ? account : {
      accountId: 'test-workspace', rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300 } },
    } });
  };
  for (const sandbox of ['unelevated', 'elevated']) {
    await writeFile(file, '[tui]\nscreen_reader_detection_done = true\n[windows]\nsandbox = "' + sandbox + '"\n');
    assert.deepEqual(await manager.refresh(id), { updated: 1, errors: 0 });
  }
  await writeFile(file, 'model = "gpt-5.4"\nmodel_reasoning_effort = "high"\n'
    + 'model_reasoning_summary = "auto"\nmodel_verbosity = "medium"\n');
  assert.deepEqual(await manager.refresh(id), { updated: 1, errors: 0 });
  const project = '[projects.' + JSON.stringify(path.join(root, 'example project')) + ']\n';
  const modelNotice = '[tui.model_availability_nux]\n"fixture-model" = ';
  const appTool = '[apps.connector_0123456789abcdef0123456789abcdef.tools."github.create_pull_request"]\n';
  for (const config of ['cli_auth_credentials_store="file"', 'chatgpt_base_url="https://example.invalid"',
    'openai_base_url="https://example.invalid/v1"', 'model_provider="custom"', '[model_providers.openai]\nname="custom"',
    'sqlite_home=".."', 'log_dir="../logs"', 'profile="one"\n[profiles.one]\nchatgpt_base_url="https://example.invalid"']) {
    await writeFile(file, config);
    assert.deepEqual(await manager.refresh(id), { updated: 0, errors: 1 });
    assert.equal(store.profile(id).error, 'PROFILE_CONFIG_ISOLATION');
    assert.equal(store.profiles[0].state, 'stale');
  }
  await writeFile(file, '[tui');
  assert.deepEqual(await manager.refresh(id), { updated: 0, errors: 1 });
  assert.equal(store.profile(id).error, 'PROFILE_CONFIG_SYNTAX');
  assert.deepEqual(await manager.run('listSkills', { id }), []);
  assert.equal(calls, 3);
  const config = '\ufeff# Written by Codex\nwindows.sandbox = "elevated"\ncli_auth_credentials_store = "keyring"\n'
    + project + 'trust_level="trusted"\n[projects.' + JSON.stringify(path.join(root, 'other project')) + ']\ntrust_level="untrusted"\n'
    + modelNotice + '3\n' + appTool + 'approval_mode="approve"\nenabled=true\n'
    + '[notice]\nhide_full_access_warning=true\n[future_config]\nextra=9223372036854775807\n';
  await writeFile(file, config);
  assert.deepEqual(await manager.refresh(id), { updated: 1, errors: 0 });
  assert.equal(store.profile(id).error, null);
  assert.equal(await readFile(file, 'utf8'), config);
});

test('window percentages and account or model restrictions remain distinct', () => {
  const response = { ordinaryUsageAllowed: true, rateLimitsByLimitId: {
    codex: { primary: { usedPercent: 0, windowDurationMins: 300 } },
    premium: { primary: { usedPercent: 100, windowDurationMins: 300 }, spendControlReached: true },
  } };
  const windows = windowsView(response);
  const evidence = limitEvidence(response);
  const now = Date.now();
  assert.deepEqual(windows.map((w) => [w.key, w.used, w.scope]), [['primary', 0, undefined], ['premium:primary', 100, 'premium']]);
  assert.deepEqual(evidence.blockedScopes, ['premium']);
  assert.equal(usageState(windows, now, now, evidence), 'available');
  assert.equal(usageState(windows, now, now, { ...evidence, allowed: false }), 'reached');
  response.rateLimitsByLimitId.codex.spendControlReached = true;
  assert.equal(usageState(windows, now, now, limitEvidence(response)), 'reached');
  assert.deepEqual(windowsView({ rateLimits: { primary: {} } }), []);
});

test('session readings preserve the earlier high window and discard expired or superseded readings', async (t) => {
  const root = await temp(t);
  const now = new Date('2026-11-27T14:00:00Z').getTime();
  const directory = path.join(root, 'sessions', '2026', '11', '27');
  await mkdir(directory, { recursive: true });
  const id = 'aaefad52-8dae-450a-9df4-6294ddca3f6c';
  const workspace = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
  const epoch = now / 1000;
  const quota = (used, reset) => ({ timestamp: new Date(now - 120000).toISOString(), type: 'event_msg',
    payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { window_minutes: 300, used_percent: used, resets_at: reset } } } });
  const rows = [{ type: 'session_meta', payload: { id, creator_account_id: workspace } }, quota(99, epoch + 600),
    quota(88, epoch + 1200), quota(12, epoch + 1200), quota(100, epoch - 5), { ...quota(100, epoch + 1234), type: 'response_item' }];
  await writeFile(path.join(directory, 'rollout-2026-11-27T12-00-00-' + id + '.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const readings = await recentSessionUsage(root, now);
  assert.deepEqual(readings.map((r) => [r.used, r.session, r.workspace, r.reset]), [[99, id, workspace, (epoch + 600) * 1000]]);
});

test('a workspace requested at enrollment cannot silently bind a different one', async () => {
  const db = new Store(':memory:');
  try {
    const workspaceId = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
    const id = db.add({ ...profile, workspaceId });
    const manager = new Manager(db, '', {});
    const account = { account: { type: 'chatgpt', email: 'a@example.com', planType: 'plus' }, userId: 'user',
      workspaceRouting: { chatgptAccountId: 'other' } };
    const server = { request: async () => account };
    await assert.rejects(manager.checkLogin(server, id, true), /ACCOUNT_MISMATCH/);
    assert.equal(db.identity(id), null);
    assert.equal(db.profile(id).workspaceId, workspaceId);
    account.workspaceRouting.chatgptAccountId = workspaceId;
    assert.equal(await manager.checkLogin(server, id, true), 'signedIn');
  } finally { db.db.close(); }
});

test('global refresh tracks the standard login separately from another member of the same workspace', async (t) => {
  const root = await temp(t);
  const original = process.env.CODEX_HOME;
  process.env.CODEX_HOME = root;
  const store = new Store(':memory:');
  try {
    const id = store.add(profile);
    const manager = new Manager(store, path.join(root, 'profiles'), { notify() {} });
    manager.clients.cli = { supported: true, bin: 'fixture' };
    let standardUser = 'external';
    const server = (user, used) => ({ request: async (method) => {
      if (method === 'config/read') return { config: { cli_auth_credentials_store: 'file', chatgpt_base_url: 'https://chatgpt.com/backend-api/' },
        layers: [{ name: { type: 'user', file: path.join(root, 'config.toml') }, version: 'test', config: {} }] };
      if (method === 'account/read') return { userId: user, account: { type: 'chatgpt', email: user + '@example.com', planType: 'team' },
        workspaceRouting: { chatgptAccountId: 'shared-workspace' } };
      if (method === 'account/rateLimits/read') return { accountId: 'shared-workspace', rateLimits: { primary: { usedPercent: used, windowDurationMins: 300 } } };
      assert.fail(method);
    } });
    manager.withServer = async (home, fn, opts) => {
      assert.equal(opts.useConfiguredStore, true);
      assert.equal(home, root);
      return fn(server(standardUser, 100));
    };
    manager.rpc = async (_id, fn) => fn(server('managed', 0));
    assert.deepEqual(await manager.run('refresh'), { updated: 2, errors: 0 });
    const reading = manager.view().standardUsage;
    assert.equal(reading.profileId, null);
    assert.equal(reading.state, 'reached');
    assert.equal(reading.windows[0].used, 100);
    assert.equal(store.profiles[0].windows[0].used, 0);
    standardUser = 'managed';
    await manager.run('refresh');
    assert.equal(manager.view().standardUsage.profileId, id);
    manager.withServer = async () => { throw new Error('offline'); };
    await manager.run('refresh');
    assert.deepEqual(manager.view().standardUsage, { status: 'error', error: 'USAGE_UNAVAILABLE' });
  } finally {
    if (original === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = original;
    store.db.close();
  }
});

test('OAuth targets and environment are bounded', () => {
  assert.equal(allowedLoginUrl('https://auth.openai.com/authorize?state=mock'), true);
  for (const invalid of ['http://auth.openai.com', 'https://auth.openai.com.evil.invalid', 'https://chatgpt.com:9000', 'https://evil@chatgpt.com', 'https://auth.openai.com\\foo', 'file:///temp/secret']) {
    assert.equal(allowedLoginUrl(invalid), false);
  }
  assert.deepEqual(Object.keys(codexEnvironment('fixture')).filter((key) => /OPENAI|OTEL|CODEX|TOKEN/i.test(key)), ['CODEX_HOME']);
  assert.equal(validSetting('__proto__', true), false);
  assert.equal(validSetting('frequency', 1), false);
});

test('protocol projection excludes supplied secrets and rejects invalid sessions and windows', () => {
  assert.deepEqual(accountView({ account: { type: 'chatgpt', email: 'demo@example.com', planType: 'plus', token: 'synthetic' } }),
    { auth: 'signedIn', email: 'demo@example.com', plan: 'plus' });
  assert.deepEqual(windowsView({ rateLimits: { primary: { usedPercent: 102 } } }), []);
  assert.deepEqual(sessionView({ data: [{ id: '--help', cwd: 'C:/test', updatedAt: 100 }] }), []);
  assert.deepEqual(sessionView({ data: [{ id: 'ded0ad52-8dae-450a-9df4-6294ddca3f6c', cwd: 'C:/test', updatedAt: 100, preview: 'synthetic' }] }),
    [{ id: 'ded0ad52-8dae-450a-9df4-6294ddca3f6c', resumeId: 'ded0ad52-8dae-450a-9df4-6294ddca3f6c', cwd: 'C:/test', updatedAt: 100000, status: 'unknown' }]);
});

test('shared history reads ordered text across pages and ignores other items', async () => {
  const oldest = { type: 'userMessage', content: [{ type: 'text', text: 'First\r\nquestion' }, { type: 'image', url: 'image-data' }] };
  const latest = { type: 'agentMessage', text: '\x1bAnswer' };
  const server = { request: async (method, { sortDirection, cursor }) => {
    assert.equal(method, 'thread/turns/list');
    assert.equal(sortDirection, 'asc');
    return cursor
      ? { data: [{ items: [latest] }], nextCursor: null }
      : { data: [{ items: [oldest, { type: 'commandExecution', aggregatedOutput: 'tool-data' }] }], nextCursor: 'next' };
  } };
  assert.deepEqual(await readSessionMessages(server, 'fixture'), [
    { role: 'user', text: 'First\nquestion' }, { role: 'assistant', text: 'Answer' },
  ]);
  await assert.rejects(readSessionMessages({ request: async () => ({ data: [] }) }, 'fixture'), /SESSION_CONTEXT_EMPTY/);
  await assert.rejects(readSessionMessages({ request: async () => ({ data: [], nextCursor: 'next' }) }, 'fixture'), /CODEX_REQUEST_FAILED/);
});

test('mock app-server handles handshake, sanitized failures and timeouts', async (t) => {
  const home = await temp(t);
  await writeFile(path.join(home, 'app-server'), `
    const readline = require('node:readline');
    readline.createInterface({input:process.stdin}).on('line', (line) => {
      const req = JSON.parse(line);
      if (req.method === 'initialize') console.log(JSON.stringify({id:req.id,result:{}}));
      if (req.method === 'config/read') console.log(JSON.stringify({id:req.id,result:{config:{cli_auth_credentials_store:'keyring'}}}));
      if (req.method === 'account/read') console.log(JSON.stringify({id:req.id,result:{account:null}}));
      if (req.method === 'failure') console.log(JSON.stringify({id:req.id,error:{message:'synthetic secret'}}));
    });
  `);
  const server = new AppServer(process.execPath, home);
  try {
    await server.init();
    assert.equal(accountView(await server.request('account/read')).auth, 'signedOut');
    await assert.rejects(server.request('failure'), { message: 'CODEX_REQUEST_FAILED' });
    await assert.rejects(server.request('timeout', undefined, 30), { message: 'CODEX_TIMEOUT' });
  } finally { await server.close(); }
  assert.throws(() => process.kill(server.pid, 0), { code: 'ESRCH' });
});

test('chat streams through stdio and scopes interrupt and approvals to the correct connection', async (t) => {
  const home = await temp(t);
  await writeFile(path.join(home, 'app-server'), `
    const { randomUUID } = require('node:crypto');
    const threadId = randomUUID();
    const notify = (method, values) => console.log(JSON.stringify({ method, params: { threadId, ...values } }));
    const reply = (id, result) => console.log(JSON.stringify({id, result}));
    require('node:readline').createInterface({input:process.stdin}).on('line', (line) => {
      const request = JSON.parse(line);
      if (request.method === 'initialize') reply(request.id, {});
      if (request.method === 'config/read') reply(request.id, { config: { cli_auth_credentials_store: 'keyring' } });
      if (request.method === 'thread/start') reply(request.id, { thread: { id: threadId }, model: 'fixture' });
      if (request.method === 'model/list') {
        reply(request.id, request.params.cursor ? { data: [
          { model: 'alternate', displayName: 'Alternate' },
          { model: 'hidden-fixture', hidden: true },
        ] } : { data: [{ model: 'fixture', displayName: 'Fixture' }], nextCursor: 'page-2' });
      }
      if (request.method === 'turn/start') {
        const expectedModel = request.params.input[0].text === 'First prompt' ? 'alternate' : undefined;
        if (request.params.model !== expectedModel) {
          console.log(JSON.stringify({ id: request.id, error: { message: 'Wrong model for this conversation' } }));
          return;
        }
        notify('turn/started', { turn: { id: 'turn' } });
        reply(request.id, { turn: { id: 'turn' } });
        notify('item/completed', { turnId: 'turn', item: { type: 'userMessage', id: 'user', content: request.params.input } });
        notify('item/agentMessage/delta', { turnId: 'turn', itemId: 'answer', delta: 'Streaming' });
        if (request.params.input[0].text === 'Second prompt') {
          notify('item/started', { turnId: 'turn', item: { type: 'fileChange', id: 'patch', changes: [{ path: 'fixture.txt' }] } });
          console.log(JSON.stringify({ id: 'approve', method: 'item/fileChange/requestApproval',
            params: { threadId, turnId: 'turn', itemId: 'patch' } }));
        } else {
          console.log(JSON.stringify({ id: 'approve', method: 'item/commandExecution/requestApproval',
            params: { threadId, turnId: 'turn', command: 'echo fixture' } }));
        }
      }
      if (request.id === 'approve') {
        notify('item/completed', { turnId: 'turn', item: { type: 'agentMessage', id: 'answer', text: request.result.decision } });
        notify('turn/completed', { turn: { id: 'turn', status: 'completed' } });
      }
      if (request.method === 'turn/interrupt') {
        reply(request.id, {});
        notify('turn/completed', { turn: { id: 'turn', status: 'interrupted' } });
      }
    });
  `);
  const makeChat = (account) => {
    const server = new AppServer(process.execPath, home);
    return new Chat({ account, server, project: home, verify: async () => {}, publish: () => {} });
  };
  const [first, second] = ['First fixture', 'Second fixture'].map(makeChat);
  async function waitFor(condition) {
    for (let retry = 0; retry < 100; retry++) {
      if (condition()) return;
      await delay(10);
    }
    assert.fail('Timed out waiting for chat state');
  }
  try {
    await Promise.all([first, second].map(async (chat) => { await chat.server.init(); await chat.open(); }));
    assert.deepEqual(first.snapshot().models.map(({ id }) => id), ['fixture', 'alternate']);
    assert.throws(() => first.selectModel('hidden-fixture'), /INVALID_INPUT/);
    assert.equal(first.selectModel('alternate').model, 'alternate');
    assert.equal(second.snapshot().model, 'fixture');
    await Promise.all([first.send('First prompt'), second.send('Second prompt')]);
    assert.throws(() => first.selectModel('fixture'), /BUSY/);
    await waitFor(() => first.snapshot().approvals.length && second.snapshot().approvals.length);
    assert.deepEqual(first.snapshot().messages.map(({ text }) => text), ['First prompt', 'Streaming']);
    assert.deepEqual(second.snapshot().messages.map(({ text }) => text), ['Second prompt', 'Streaming']);
    const approval = first.snapshot().approvals[0];
    const fileApproval = second.snapshot().approvals[0];
    assert.equal(fileApproval.canAccept, true);
    assert.deepEqual(fileApproval.files, ['fixture.txt']);
    assert.throws(() => second.decide(approval.token, true), /INVALID_INPUT/);
    first.decide(approval.token, true);
    await second.interrupt();
    await waitFor(() => !first.running && !second.running);
    assert.equal(first.snapshot().messages.at(-1).text, 'accept');
    assert.equal(second.snapshot().notice, 'interrupted');
  } finally {
    await Promise.all([first.close(), second.close()]);
  }
});

test('manager rejects undeclared commands and protects an active CLI profile', async () => {
  const db = new Store(':memory:');
  const manager = new Manager(db, '', {});
  await assert.rejects(manager.run('constructor'), /INVALID_INPUT/);
  await assert.rejects(manager.run('open', { key: '__proto__' }), /INVALID_INPUT/);
  const id = await manager.run('add', profile);
  assert.match(id, uuid);
  db.lease(id, process.pid);
  await assert.rejects(manager.run('login', { id }), /SESSION_ACTIVE/);
  await assert.rejects(manager.run('remove', { id }), /SESSION_ACTIVE/);
  assert.equal(db.profile(id).name, profile.name);
  db.db.close();
});

test('copying a profile sign-in link keeps the same local OAuth attempt open', { timeout: 5000 }, async () => {
  const db = new Store(':memory:');
  const id = db.add(profile);
  const other = db.add({ ...profile, name: 'Another profile' });
  const url = 'https://auth.openai.com/authorize?state=fixture';
  const copied = [];
  const opened = [];
  const calls = [];
  const manager = new Manager(db, '', { copyText: (link) => copied.push(link), openLogin: async (link) => opened.push(link) });
  const server = new EventEmitter();
  server.request = async (method, args) => {
    calls.push(method);
    if (method === 'account/login/start') return { type: 'chatgpt', loginId: 'fixture', authUrl: url };
    assert.equal(method, 'account/login/cancel');
    assert.equal(args.loginId, 'fixture');
  };
  manager.rpc = async (profile, callback) => { assert.equal(profile, id); return callback(server); };
  let showCopied;
  const ready = new Promise((resolve) => { showCopied = resolve; });
  manager.on('change', ({ login }) => { if (login?.stage === 'copied') showCopied(); });
  const login = manager.run('copyLoginLink', { id });
  try {
    await Promise.race([ready, login]);
    assert.deepEqual(copied, [url]);
    assert.deepEqual(opened, []);
    assert.equal(JSON.stringify(manager.view()).includes(url), false);
    await assert.rejects(manager.run('copyLoginLink', { id: other }), /BUSY/);
    assert.equal(await manager.run('copyLoginLink', { id }), true);
    assert.equal(await manager.run('login', { id }), true);
    assert.deepEqual(copied, [url, url]);
    assert.deepEqual(opened, [url]);
  } finally {
    await manager.run('cancelLogin');
    await login;
    db.db.close();
  }
  assert.deepEqual(calls, ['account/login/start', 'account/login/cancel']);
});

test('device sign-in uses an official verification address and verifies the selected profile after completion', { timeout: 5000 }, async () => {
  const db = new Store(':memory:');
  const id = db.add(profile);
  const url = 'https://auth.openai.com/codex/device';
  const code = 'TEST-1234';
  const clipboard = [];
  const workspace = '23337aff-0929-4be7-ab38-e3e1971d42a0';
  const manager = new Manager(db, '', { copyText: (value) => clipboard.push(value),
    openLogin: () => assert.fail('Device sign-in should not open a browser') });
  const server = new EventEmitter();
  server.request = async (method, params) => {
    if (method === 'account/login/start') {
      assert.deepEqual(params, { type: 'chatgptDeviceCode' });
      return { type: 'chatgptDeviceCode', loginId: 'fixture', verificationUrl: url, userCode: code };
    }
    if (method === 'account/read') return {
      account: { type: 'chatgpt', email: 'fixture@example.com', planType: 'plus' },
      workspaceRouting: { chatgptAccountId: workspace },
    };
    assert.equal(method, 'account/login/cancel');
  };
  manager.rpc = async (profile, callback) => { assert.equal(profile, id); return callback(server); };
  let showDevice;
  const ready = new Promise((resolve) => { showDevice = resolve; });
  manager.on('change', ({ login }) => { if (login?.stage === 'device') showDevice(); });
  const signingIn = manager.run('deviceLogin', { id });
  try {
    await Promise.race([ready, signingIn]);
    assert.deepEqual(manager.view().login.device, { code, url });
    assert.equal(await manager.run('copyDeviceLogin', { id, key: 'url' }), true);
    assert.equal(await manager.run('copyDeviceLogin', { id, key: 'code' }), true);
    assert.deepEqual(clipboard, [url, code]);
    server.emit('login', { loginId: 'fixture', success: true });
    assert.equal(await signingIn, true);
    assert.equal(db.profile(id).auth, 'signedIn');
    assert.equal(db.profile(id).workspaceId, workspace);
    assert.equal(manager.view().login, null);
    await assert.rejects(manager.run('copyDeviceLogin', { id, key: 'code' }), /INVALID_INPUT/);
  } finally {
    await manager.run('cancelLogin');
    await signingIn.catch(() => {});
    db.db.close();
  }
});

test('closing Codex processes requires confirmation and reports remaining clients', async (t) => {
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  let confirmed = false;
  let calls = 0;
  let running = { cli: false, ide: true, desktop: false };
  const manager = new Manager(store, '', {
    confirmCloseClients: async () => confirmed,
    closeCodexClients: async () => {
      calls++;
      assert.equal(manager.busy, 'closeCodexClients');
      return running;
    },
  });
  assert.equal(await manager.run('closeCodexClients'), false);
  assert.equal(calls, 0);
  confirmed = true;
  await assert.rejects(manager.run('closeCodexClients'), { message: 'CLOSE_CLIENTS_INCOMPLETE', blockingClients: ['ide'] });
  assert.equal(manager.view().clients.find(({ key }) => key === 'ide').running, true);
  running = { cli: false, ide: false, desktop: false };
  assert.equal(await manager.run('closeCodexClients'), true);
  assert.equal(manager.view().clients.find(({ key }) => key === 'ide').running, false);
  running = { cli: null, ide: null, desktop: null };
  await assert.rejects(manager.run('closeCodexClients'), /SHARED_PROCESS_SCAN_FAILED/);
  assert.equal(calls, 3);
});

test('a previously verified profile cannot resume under another workspace', async () => {
  const db = new Store(':memory:');
  const manager = new Manager(db, '', {});
  const id = db.add(profile);
  const initial = { account: { type: 'chatgpt', email: 'test@example.com', planType: 'plus' }, userId: 'fixture',
    workspaceRouting: { chatgptAccountId: 'workspace-initial' } };
  const other = { ...initial, workspaceRouting: { chatgptAccountId: 'workspace-other' } };
  assert.notEqual(accountKey(initial), accountKey(other));
  const methods = [];
  assert.equal(await manager.checkLogin({ request: async () => initial }, id), 'signedIn');
  await assert.rejects(manager.checkLogin({ request: async (method) => { methods.push(method); return other; } }, id, true), /ACCOUNT_MISMATCH/);
  assert.deepEqual(methods, ['account/read', 'account/logout']);
  assert.equal(db.profile(id).auth, 'unknown');
  assert.equal(db.identity(id), accountKey(initial));
  db.db.close();
});

test('manual refresh reads both windows from an open workspace and rejects a snapshot from its sibling', async () => {
  const db = new Store(':memory:');
  const manager = new Manager(db, '', {});
  manager.clients = { cli: { supported: true, bin: 'fixture' } };
  const id = db.add(profile);
  db.lease(id, process.pid);
  const owner = { account: { type: 'chatgpt', email: 'same@example.com', planType: 'plus' },
    workspaceRouting: { chatgptAccountId: 'personal' } };
  let bucketOwner = 'personal';
  let used = 58;
  const server = { request: async (method) => method === 'account/read' ? owner : {
    accountId: bucketOwner, rateLimitsByLimitId: { codex: {
      primary: { usedPercent: used, windowDurationMins: 300 }, secondary: { usedPercent: 27, windowDurationMins: 10080 },
    } },
  } };
  manager.rpc = async (profile, fn, allowRunning) => {
    assert.equal(profile, id);
    assert.equal(allowRunning, true);
    return fn(server);
  };
  try {
    assert.deepEqual(await manager.refresh(id), { updated: 1, errors: 0 });
    assert.deepEqual(db.profiles[0].windows.map((w) => [w.minutes, 100 - w.used]), [[300, 42], [10080, 73]]);
    used = 63;
    assert.equal((await manager.refresh(id)).updated, 1);
    assert.equal(db.profiles[0].windows[0].used, 63);
    bucketOwner = 'team';
    assert.equal((await manager.refresh(id)).errors, 1);
    assert.deepEqual(db.profiles[0].windows, []);
    assert.equal(db.profiles[0].updated, null);
  } finally { db.db.close(); }
});

test('local Codex lists the most recently updated sessions in the correct profile', async (t) => {
  const installed = await detectCli();
  if (!installed.supported) return t.skip('Requires supported Codex CLI on Windows.');
  const root = await temp(t);
  const db = new Store(':memory:');
  const handoff = [];
  const manager = new Manager(db, root, { copyText: () => assert.fail('Sharing should not use the clipboard') });
  manager.clients = { cli: installed };
  const id = db.add(profile);
  const emptyId = db.add({ ...profile, name: 'Other account' });
  const directory = path.join(root, id, 'sessions', '2026', '01', '01');
  await mkdir(directory, { recursive: true });
  const older = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
  const newer = 'fab2ad52-8dae-450a-9df4-6294ddca3f6c';
  try {
    for (const [thread, created, updated, source, provider] of [
      [older, '10', '15', 'exec', 'fixture-provider'],
      [newer, '11', '12', 'cli', 'openai'],
    ]) {
      const timestamp = '2026-01-01T' + created + ':00:00Z';
      const file = path.join(directory, 'rollout-2026-01-01T' + created + '-00-00-' + thread + '.jsonl');
      const data = [
        { timestamp, type: 'session_meta', payload: { id: thread, session_id: thread, timestamp, cwd: root,
          source, model_provider: provider, originator: 'codex', cli_version: '0.172.0', account_scoped: false } },
        { timestamp, type: 'response_item', payload: { type: 'message', role: 'user',
          content: [{ type: 'input_text', text: 'Synthetic turn' }] } },
        { timestamp, type: 'event_msg', payload: { type: 'user_message', message: 'Synthetic turn', kind: 'plain' } },
        { timestamp, type: 'event_msg', payload: { type: 'agent_message', message: 'Synthetic response' } },
      ];
      await writeFile(file, data.map((item) => JSON.stringify(item)).join('\n') + '\n');
      const modified = new Date('2026-01-01T' + updated + ':00:00Z');
      await utimes(file, modified, modified);
    }
    const page = await manager.run('sessions', { id });
    assert.deepEqual(page.items.map(({ id, canResume }) => [id, canResume]), [[older, true], [newer, true]]);
    assert.deepEqual(await manager.run('sessions', { id: emptyId }), { items: [], more: false });
    assert.equal(JSON.stringify(page).includes('Synthetic turn'), false);
    await assert.rejects(manager.run('shareSession', { id, target: emptyId, thread: newer }), /LOGIN_REQUIRED/);
    for (const owner of [id, emptyId]) db.applyAccount(owner, { auth: 'signedIn', email: 'fixture@example.com', plan: 'plus' }, Date.now());
    manager.checkLogin = async (_server, source) => {
      if (source !== id) throw new Error('ACCOUNT_MISMATCH');
      return 'signedIn';
    };
    await assert.rejects(manager.run('shareSession', { id, target: emptyId, thread: newer }), /ACCOUNT_MISMATCH/);
    assert.deepEqual(handoff, []);
    assert.deepEqual(await manager.run('sessions', { id: emptyId }), { items: [], more: false });
    manager.checkLogin = async (_server, source) => {
      assert.ok([id, emptyId].includes(source));
      return 'signedIn';
    };
    manager.openCliSession = async (...args) => { handoff.push(args); };
    await assert.rejects(manager.run('shareSession', { id, target: emptyId, thread: 'ded0ad52-8dae-450a-9df4-000000000000' }), /SESSION_MISSING/);
    assert.equal(await manager.run('shareSession', { id, target: emptyId, thread: newer }), true);
    const [destination, project, copyId] = handoff[0];
    assert.equal(destination, emptyId);
    assert.equal(project, root);
    assert.notEqual(copyId, newer);
    const targetSessions = await manager.run('sessions', { id: emptyId });
    assert.equal(targetSessions.items[0].id, copyId);
    await manager.rpc(emptyId, async (server) => {
      const messages = await readSessionMessages(server, copyId);
      assert.deepEqual(messages.map(({ text }) => text), ['Synthetic turn', 'Synthetic response']);
      const resumed = await server.request('thread/resume', { threadId: copyId, excludeTurns: true });
      assert.equal(resumed.thread.id, copyId);
    });
    const shared = await manager.run('sessions', { id: 'all' });
    assert.deepEqual(shared.items.map(({ id }) => id), [copyId, older]);
    assert.deepEqual(shared.unavailable, []);
    const rejected = db.add(profile);
    db.applyAccount(rejected, { auth: 'signedIn', email: 'fixture@example.com', plan: 'plus' }, Date.now());
    await writeFile(path.join(await profileHome(root, rejected), 'config.toml'), '[tui.model_availability_nux]\nfixture="invalid"\n');
    const partial = await manager.run('sessions', { id: 'all' });
    assert.deepEqual(partial.unavailable, [{ id: rejected, error: 'PROFILE_CONFIG_UNSUPPORTED' }]);
    assert.deepEqual(partial.items.map(({ id }) => id), [copyId, older]);
    manager.clients.ide = { detected: true, extension: 'fixture' };
    manager.requireIdeClosed = async () => {};
    manager.openProfileIde = async (...args) => { handoff.push(args); };
    assert.equal(await manager.run('shareSession', { id: emptyId, target: emptyId, thread: copyId, key: 'ide' }), true);
    assert.deepEqual(handoff[1], [emptyId, root]);

    const desktopHome = await mkdir(path.join(root, 'desktop-fixture'), { recursive: true });
    manager.clients.desktop = { detected: true };
    manager.withDesktopHistory = (requested, callback) => {
      assert.ok(requested === undefined || requested === emptyId);
      return manager.withServer(desktopHome, (server) => callback(server, desktopHome, emptyId));
    };
    manager.system.openDesktopThread = async (id) => { handoff.push(id); };
    assert.equal(await manager.run('shareSession', { id: emptyId, target: emptyId, thread: copyId, key: 'desktop' }), true);
    const desktopCopy = handoff[2];
    assert.notEqual(desktopCopy, copyId);
    await manager.withServer(desktopHome, async (server) => {
      assert.deepEqual((await readSessionMessages(server, desktopCopy)).map(({ text }) => text), ['Synthetic turn', 'Synthetic response']);
    });
    assert.equal(db.sessionGroups().get('desktop/' + desktopCopy), db.sessionGroups().get(id + '/' + newer));
    assert.equal((await manager.run('sessions', { id: 'all' })).items.length, 2);
    const rollout = path.join(directory, 'rollout-2026-01-01T11-00-00-' + newer + '.jsonl');
    let confirm = false;
    manager.system.confirmDeleteSession = async (session, owner) => {
      assert.equal(session.id, newer);
      assert.equal(owner, profile.name);
      return confirm;
    };
    db.favorite(id, newer);
    assert.equal(await manager.run('deleteSession', { id, thread: newer }), false);
    await access(rollout);
    confirm = true;
    assert.equal(await manager.run('deleteSession', { id, thread: newer }), true);
    await assert.rejects(access(rollout), { code: 'ENOENT' });
    assert.deepEqual((await manager.run('sessions', { id })).items.map((x) => x.id), [older]);
    assert.equal(db.favorites(id).has(newer), false);
    assert.equal(db.sessionGroups().has(id + '/' + newer), false);
    assert.equal((await manager.run('sessions', { id: emptyId })).items[0].id, copyId);
    const chat = await manager.run('chatOpen', { id: emptyId, thread: copyId });
    assert.equal(chat.thread, copyId);
    assert.deepEqual(chat.messages.map(({ text }) => text), ['Synthetic turn', 'Synthetic response']);
    assert.equal((await manager.run('chatOpen', { id: emptyId, thread: copyId })).id, chat.id);
    await assert.rejects(manager.run('deleteSession', { id: emptyId, thread: copyId }), /SESSION_DELETE_ACTIVE/);
    const secondChat = await manager.run('shareSession', { id: emptyId, target: id, thread: copyId, key: 'chat' });
    assert.notEqual(secondChat.thread, copyId);
    assert.notEqual(secondChat.account, chat.account);
    assert.deepEqual(secondChat.messages.map(({ text }) => text), ['Synthetic turn', 'Synthetic response']);
    assert.equal((await manager.run('chatList')).length, 2);
    await manager.run('chatClose', { id: chat.id });
    await manager.run('chatClose', { id: secondChat.id });
    manager.system.chooseDirectory = async () => root;
    manager.clients.cli = { ...installed, bin: path.join(root, 'removed', 'codex.exe') };
    const freshChat = await manager.run('chatOpen', { id });
    assert.equal(manager.bin, installed.bin);
    assert.match(freshChat.thread, uuid);
    assert.deepEqual(freshChat.messages, []);
    await manager.run('chatClose', { id: freshChat.id });
  } finally { manager.stop(); db.db.close(); }
});

test('shared CLI login confirms the target before writing the keyring setting', async (t) => {
  const root = await temp(t);
  const home = path.join(root, 'shared');
  const envHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  const store = new Store(':memory:');
  const id = store.add(profile);
  const target = { account: { type: 'chatgpt', email: 'same@example.com', planType: 'team' }, userId: 'same',
    workspaceRouting: { chatgptAccountId: 'team' } };
  const previous = { ...target, account: { ...target.account, planType: 'plus' }, workspaceRouting: { chatgptAccountId: 'personal' } };
  store.bindIdentity(id, accountKey(target, true)); // Binding saved by 0.1.3.
  store.applyAccount(id, accountView(target), Date.now());
  const server = new EventEmitter();
  const calls = [];
  let browserAccount = previous;
  let account = previous;
  let keyring = false;
  let consent = false;
  let freshAccount;
  let memberships = [];
  let workspaceRequiresBrowser = false;
  const manager = new Manager(store, path.join(root, 'profiles'), {
    confirmShared: async (_profile, migration) => { assert.equal(migration, true); return consent; },
    openLogin: async (url) => {
      assert.equal(url, 'https://auth.openai.com/authorize');
      account = browserAccount;
      server.emit('login', { loginId: 'synthetic', success: true });
    },
  });
  manager.clients = { cli: { supported: true, bin: 'fixture' } };
  manager.requireSharedClientsClosed = async () => {};
  manager.rpc = async (_id, callback) => callback({ request: async (method) => method === 'account/read' ? target : {
    accountId: 'team', rateLimits: { primary: { usedPercent: 0, windowDurationMins: 300 } },
  } });
  manager.withServer = async (selectedHome, callback, options) => {
    assert.equal(selectedHome, home);
    if (options.useConfiguredStore) {
      return callback({ request: (method, params) => method === 'account/read' ? freshAccount ?? account : server.request(method, params) });
    }
    return callback(server);
  };
  server.request = async (method, params) => {
    calls.push(method);
    if (method === 'config/read') return {
      config: { cli_auth_credentials_store: 'keyring', chatgpt_base_url: 'https://chatgpt.com/backend-api/' },
      layers: [
        { name: { type: 'sessionFlags' }, config: { cli_auth_credentials_store: 'keyring' } },
        { name: { type: 'user', file: path.join(home, 'config.toml') }, version: 'fixture-version',
          config: { cli_auth_credentials_store: keyring ? 'keyring' : 'file' } },
      ],
    };
    if (method === 'account/read') return account;
    if (method === 'accountSession/list') return { activeSessionId: 'login', sessions: [
      { isActive: true, sessionId: 'login', userId: 'same', workspaces: memberships.map((accountId) => ({ accountId })) },
    ] };
    if (method === 'accountSession/switch') {
      assert.deepEqual(params, { sessionId: 'login', accountId: 'team', allowBrowserLogin: false });
      if (workspaceRequiresBrowser) throw new Error('CODEX_REQUEST_FAILED');
      account = target;
      return {};
    }
    if (method === 'account/login/start') return { type: 'chatgpt', loginId: 'synthetic', authUrl: 'https://auth.openai.com/authorize' };
    if (method === 'config/value/write') {
      assert.deepEqual(params, { keyPath: 'cli_auth_credentials_store', value: 'keyring', mergeStrategy: 'replace', expectedVersion: 'fixture-version' });
      keyring = true;
      return { status: 'ok' };
    }
    throw new Error('Unexpected RPC ' + method);
  };
  try {
    await assert.rejects(manager.run('sharedLogin', { id }), /SHARED_BROWSER_REQUIRED/);
    assert.equal(calls.includes('account/login/start'), false);
    assert.equal(calls.includes('config/value/write'), false);
    assert.equal(await manager.run('sharedLogin', { id, value: true }), false);
    assert.equal(store.selected, null);
    calls.length = 0;
    consent = true;
    await assert.rejects(manager.run('sharedLogin', { id, value: true }), /SHARED_ACCOUNT_MISMATCH/);
    assert.equal(calls.includes('config/value/write'), false);
    browserAccount = target;
    freshAccount = previous;
    await assert.rejects(manager.run('sharedLogin', { id, value: true }), /SHARED_ACCOUNT_MISMATCH/);
    assert.equal(store.selected, null);
    freshAccount = target;
    assert.equal(await manager.run('sharedLogin', { id }), true);
    assert.equal(store.identity(id), accountKey(target));
    assert.equal(store.selected, null);
    assert.equal(keyring, true);
    assert.equal(store.profile(id).workspaceId, 'team');
    assert.equal(store.activity().filter((entry) => entry.kind === 'sharedLoginCompleted').length, 1);
    account = previous;
    memberships = ['personal', 'team'];
    manager.system.confirmShared = async () => true;
    calls.length = 0;
    assert.equal(await manager.run('sharedLogin', { id }), true);
    assert.ok(calls.includes('accountSession/switch'));
    assert.equal(calls.includes('account/login/start'), false);
    account = previous;
    workspaceRequiresBrowser = true;
    calls.length = 0;
    await assert.rejects(manager.run('sharedLogin', { id }), /SHARED_BROWSER_REQUIRED/);
    assert.ok(calls.includes('accountSession/switch'));
    assert.equal(calls.includes('account/login/start'), false);
    calls.length = 0;
    account = previous;
    manager.requireSharedClientsClosed = async () => { throw new Error('SHARED_CLIENTS_RUNNING'); };
    assert.equal(await manager.run('select', { id }), true);
    assert.equal(store.selected, id);
    assert.deepEqual(calls, []);
    await assert.rejects(manager.run('sharedLogin', { id }), /SHARED_CLIENTS_RUNNING/);
    assert.equal(store.selected, id);
    assert.deepEqual(calls, ['config/read', 'account/read', 'accountSession/list']);
    keyring = false;
    calls.length = 0;
    // An already matching account in the configured store can be reused as-is.
    assert.equal(await manager.run('sharedLogin', { id }), true);
    assert.equal(calls.includes('account/login/start'), false);
    assert.equal(calls.includes('config/value/write'), false);
  } finally {
    store.db.close();
    if (envHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = envHome;
  }
});

test('VS Code opens the isolated profile only after checking saved login', async (t) => {
  const root = await temp(t);
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  const id = store.add(profile);
  const home = path.join(root, id);
  const auth = { account: { type: 'chatgpt', email: 'fixture@example.com', planType: 'plus' }, userId: 'fixture',
    workspaceRouting: { chatgptAccountId: 'personal' } };
  const manager = new Manager(store, root, {
    openLogin: () => assert.fail('VS Code must use the saved profile'),
    confirmShared: () => assert.fail('VS Code must not change shared login'),
  });
  manager.clients.ide = { detected: true, extension: 'fixture', bin: 'fixture' };
  let wroteKeyring = false;
  manager.withServer = async (folder, callback, options) => {
    assert.equal(folder, home);
    return callback({ request: async (method) => {
      if (method === 'account/read') return options?.useConfiguredStore ? { ...auth, userId: 'unexpected' } : auth;
      if (method === 'config/value/write') {
        wroteKeyring = true;
        return { status: 'ok' };
      }
      assert.equal(method, 'config/read');
      return {
        config: { cli_auth_credentials_store: 'keyring', chatgpt_base_url: 'https://chatgpt.com/backend-api/' },
        layers: [{ name: { type: 'user', file: path.join(home, 'config.toml') }, version: 'fixture-version',
          config: wroteKeyring ? { cli_auth_credentials_store: 'keyring' } : {} }],
      };
    } });
  };
  await assert.rejects(manager.run('openProfileIde', { id }), /ACCOUNT_MISMATCH/);
  assert.equal(wroteKeyring, true);
});

test('Windows command-line argument quoting preserves quotes and trailing backslashes', () => {
  assert.equal(windowsArgument(''), '""');
  assert.equal(windowsArgument('-c'), '-c');
  assert.equal(windowsArgument('cli_auth_credentials_store="keyring"'), '"cli_auth_credentials_store=\\"keyring\\""');
  assert.equal(windowsArgument('C:\\Work Space\\'), '"C:\\Work Space\\\\"');
  assert.equal(windowsArgument('a\\"b'), '"a\\\\\\"b"');
  assert.throws(() => windowsArgument('bad\0arg'), /INVALID_INPUT/);
});

test('Windows consoles use the newest installed CLI and the chosen private home and arguments', async (t) => {
  if (process.platform !== 'win32') return t.skip('Windows console integration');
  const compiler = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  if (!await access(compiler).then(() => true, () => false)) return t.skip('Requires .NET Framework compiler');
  const root = await temp(t);
  const source = path.join(root, 'ConsoleProbe.cs');
  const bin = path.join(root, 'Console Probe.exe');
  await writeFile(source, `using System;
    using System.IO;
    class ConsoleProbe {
      static void Main(string[] args) {
        if (args.Length == 1 && args[0] == "--version") {
          Console.WriteLine("codex-cli " + File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "version.txt")));
          return;
        }
        if (args.Length == 1 && args[0] == "--reuse-window") {
          File.WriteAllLines(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ide-result"),
            new[] { Environment.GetEnvironmentVariable("CODEX_HOME"), args[0] });
          return;
        }
        var interactive = (!Console.IsInputRedirected && !Console.IsOutputRedirected).ToString().ToLowerInvariant();
        var leaked = Environment.GetEnvironmentVariable("CODEX_MANAGER_LAUNCH_EXE") ?? "";
        var target = args.Length == 2 && args[0] == "resume" && args[1] == "--all"
          ? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "history-result")
          : "console-result";
        File.WriteAllLines(target, new[] {
          Environment.GetEnvironmentVariable("CODEX_HOME"),
          args.Length > 1 ? args[1] : "",
          interactive + ":" + leaked,
          string.Join(" ", args)
        });
      }
    }`);
  await runFile(compiler, ['/nologo', '/out:' + bin, source], { windowsHide: true });
  const store = new Store(':memory:');
  t.after(() => store.db.close());
  const manager = new Manager(store, root, { chooseDirectory: async () => root });
  const standalone = path.join(root, 'Programs', 'OpenAI', 'Codex', 'bin');
  const portable = path.join(root, 'portable');
  const npmPrefix = path.join(root, 'npm');
  const npmScope = path.join(npmPrefix, 'node_modules', '@openai');
  const npmPackage = path.join(npmScope, 'codex-win32-' + process.arch);
  const triple = process.arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  const npmBin = path.join(npmPackage, 'vendor', triple, 'bin');
  const install = async (directory, version) => {
    await mkdir(directory, { recursive: true });
    await copyFile(bin, path.join(directory, 'codex.exe'));
    await writeFile(path.join(directory, 'version.txt'), version);
  };
  await install(standalone, '0.172.0');
  await install(portable, '0.99.0');
  manager.detectCli = () => detectCli({ localAppData: root, appData: root, searchPath: portable });
  manager.clients.cli = await manager.detectCli();
  assert.equal(manager.clients.cli.version, '0.172.0');
  await install(npmBin, '0.177.3');
  await writeFile(path.join(npmPackage, 'package.json'), '{}');
  const npmEntry = path.join(npmScope, 'codex', 'bin');
  await mkdir(npmEntry, { recursive: true });
  await writeFile(path.join(npmEntry, 'codex.js'), '');
  await writeFile(path.join(standalone, 'version.txt'), '0.177.3-rc.10');
  const oldProfile = store.add(profile);
  const chosen = store.add(profile);
  store.select(chosen);
  store.lease(oldProfile, process.pid);
  store.lease(chosen, process.pid);
  manager.rpc = async (id, callback, allowRunning) => {
    assert.equal(id, chosen);
    assert.equal(allowRunning, store.pid(chosen) === process.pid);
    return callback({ request: async () => ({ account: { type: 'chatgpt', email: 'same@example.com', planType: 'team' },
      workspaceRouting: { chatgptAccountId: 'team' } }) });
  };
  await manager.run('open', { key: 'cli' });
  assert.equal(manager.clients.cli.version, '0.177.3');
  assert.equal(manager.bin, path.join(npmBin, 'codex.exe'));
  const result = path.join(root, 'console-result');
  let output;
  for (let i = 0; i < 100 && !output; i++) {
    await delay(50);
    output = await readFile(result, 'utf8').catch(() => null);
  }
  assert.deepEqual(output?.trim().split(/\r?\n/).slice(0, 3), [
    path.join(root, chosen),
    'cli_auth_credentials_store="keyring"',
    'true:',
  ]);
  assert.equal(store.pid(oldProfile), process.pid);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM leases WHERE profile=?').get(chosen).n, 2);

  store.db.prepare('DELETE FROM leases WHERE profile=?').run(chosen);
  const project = path.join(root, 'Resume [Project]');
  await mkdir(project);
  const session = 'ded0ad52-8dae-450a-9df4-6294ddca3f6c';
  manager.sessions.set(chosen, { items: [{ id: session, resumeId: session, cwd: project, status: 'notLoaded' }] });
  await assert.rejects(manager.run('open', { key: 'cli', id: oldProfile, thread: session }), /SESSION_ACTIVE/);
  assert.equal(await manager.run('open', { key: 'cli', id: chosen, thread: session }), true);
  output = null;
  for (let i = 0; i < 100 && !output; i++) {
    await delay(50);
    output = await readFile(path.join(project, 'console-result'), 'utf8').catch(() => null);
  }
  assert.deepEqual(output?.trim().split(/\r?\n/).slice(0, 3), [
    path.join(root, chosen),
    'cli_auth_credentials_store="keyring"',
    'true:',
  ]);
  assert.ok(output?.trim().endsWith('resume ' + session));

  await writeFile(path.join(portable, 'version.txt'), '0.180.0');
  const previousHome = process.env.CODEX_HOME;
  process.env.CODEX_HOME = path.join(root, 'standard-home');
  try {
    assert.equal(await manager.run('openLocalHistory'), true);
    assert.equal(manager.clients.cli.version, '0.180.0');
    output = null;
    for (let i = 0; i < 100 && !output; i++) {
      await delay(50);
      output = await readFile(path.join(portable, 'history-result'), 'utf8').catch(() => null);
    }
    assert.deepEqual(output?.trim().split(/\r?\n/), [
      path.join(root, 'standard-home'),
      '--all',
      'true:',
      'resume --all',
    ]);
  } finally {
    if (previousHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previousHome;
  }

  await openIde(bin, { home: path.join(root, chosen) });
  output = null;
  for (let i = 0; i < 100 && !output?.includes('--reuse-window'); i++) {
    output = await readFile(path.join(root, 'ide-result'), 'utf8').catch(() => null);
    await delay(50);
  }
  assert.deepEqual(output?.split(/\r?\n/).slice(0, 2), [path.join(root, chosen), '--reuse-window']);
});

test('installed Codex persists the keyring setting in an isolated standard-home fixture', async (t) => {
  const installed = await detectCli();
  if (!installed.supported) return t.skip('Requires supported Codex CLI on Windows.');
  const home = await temp(t);
  const file = path.join(home, 'config.toml');
  await writeFile(file, 'cli_auth_credentials_store = "file"\n');
  const server = new AppServer(installed.bin, home, { shared: true });
  try {
    await server.init();
    const original = await sharedStoreConfig(server, home);
    assert.equal(original.keyring, false);
    const status = await server.request('config/value/write', {
      keyPath: 'cli_auth_credentials_store', value: 'keyring', mergeStrategy: 'replace', expectedVersion: original.version,
    });
    assert.equal(status.status, 'ok');
    assert.equal((await sharedStoreConfig(server, home)).keyring, true);
  } finally { server.close(); }
});

test('installed Codex accepts new preferences and reports when it falls back to defaults', async (t) => {
  const installed = await detectCli();
  if (!installed.supported) return t.skip('Requires supported Codex CLI on Windows.');
  const home = await temp(t);
  const file = path.join(home, 'config.toml');
  for (const [config, valid] of [
    ['\ufeff[notice]\nhide_full_access_warning=true\n[fixture_future]\nunknown=true\n', true],
    ['[windows]\nsandbox="fixture_invalid_value"\n', false],
  ]) {
    await writeFile(file, config);
    const server = new AppServer(installed.bin, home);
    try {
      if (valid) await server.init();
      else await assert.rejects(server.init(), { message: 'PROFILE_CONFIG_UNSUPPORTED' });
    } finally { await server.close(); }
    assert.equal(await readFile(file, 'utf8'), config);
  }
});
