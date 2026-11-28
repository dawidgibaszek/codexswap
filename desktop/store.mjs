import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { safeString, uuid } from './platform.mjs';
import { usageState } from './protocol.mjs';

export const defaults = {
  theme: 'dark', language: 'en', monitoring: false, frequency: 300, retention: 7,
  noticeNear: true, noticeReached: true, noticeReset: false, noticeAuth: true,
  tray: false, minimize: false, startup: false, mode: 'global',
};
const localChanges = ['profileSelected', 'profileAdded', 'profileRemoved', 'profileEdited', 'settingsChanged', 'cliAssigned'];
const localChangeAge = 10 * 60 * 1000;
export const palette = ['indigo', 'teal', 'sky', 'orange', 'pink', 'amber'];
function decodeUsage(value) {
  const data = JSON.parse(value);
  return Array.isArray(data) ? { windows: data, evidence: {} } : data;
}

export function profileFields(input) {
  if (!safeString(input?.name, 60) || !input.name.trim() || !palette.includes(input.color)
      || !safeString(input.avatar, 4)) throw new Error('INVALID_INPUT');
  return { name: input.name.trim(), color: input.color, avatar: input.avatar.trim() };
}

export function validSetting(key, value) {
  if (!Object.hasOwn(defaults, key)) return false;
  switch (key) {
    case 'theme': return ['light', 'dark', 'system'].includes(value);
    case 'language': return ['en', 'pl'].includes(value);
    case 'mode': return ['global', 'independent'].includes(value);
    case 'frequency': return Number.isInteger(value) && value >= 60 && value <= 3600;
    case 'retention': return Number.isInteger(value) && value >= 1 && value <= 7;
    default: return typeof value === 'boolean';
  }
}

export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL, avatar TEXT NOT NULL,
        position INTEGER NOT NULL, created INTEGER NOT NULL, auth TEXT NOT NULL DEFAULT 'unknown',
        email TEXT, plan TEXT, checked INTEGER, usage TEXT NOT NULL DEFAULT '[]', updated INTEGER,
        error TEXT, notified TEXT
      );
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS activity (id TEXT PRIMARY KEY, kind TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS activity_by_time ON activity(at);
      CREATE TABLE IF NOT EXISTS favorites (
        profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, thread TEXT NOT NULL, PRIMARY KEY (profile,thread)
      );
      CREATE TABLE IF NOT EXISTS session_copies (
        location TEXT NOT NULL, thread TEXT NOT NULL, group_id TEXT NOT NULL, PRIMARY KEY (location,thread)
      );
      CREATE TABLE IF NOT EXISTS leases (
        profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, pid INTEGER NOT NULL, PRIMARY KEY(profile,pid)
      );
      CREATE TABLE IF NOT EXISTS identities (
        profile TEXT PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE, fingerprint TEXT NOT NULL
      );
    `);
    if (!this.db.prepare('PRAGMA table_info(profiles)').all().some((column) => column.name === 'workspaceId')) {
      this.transaction(() => {
        this.db.exec('ALTER TABLE profiles ADD COLUMN workspaceId TEXT');
        this.db.exec("UPDATE profiles SET usage='[]', updated=NULL, notified=NULL");
      });
    }
    if (!this.db.prepare('PRAGMA table_info(leases)').all().find((column) => column.name === 'pid').pk) {
      this.transaction(() => this.db.exec(`
        ALTER TABLE leases RENAME TO old_leases;
        CREATE TABLE leases (profile TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, pid INTEGER NOT NULL, PRIMARY KEY(profile,pid));
        INSERT INTO leases SELECT profile,pid FROM old_leases;
        DROP TABLE old_leases;
      `));
    }
  }

  setting(key, value) {
    this.db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  }
  sessionGroups() {
    return new Map(this.db.prepare('SELECT location, thread, group_id FROM session_copies').all()
      .map(({ location, thread, group_id }) => [location + '/' + thread, group_id]));
  }
  removeSessionReferences(location, thread) {
    this.transaction(() => {
      this.db.prepare('DELETE FROM favorites WHERE profile=? AND thread=?').run(location, thread);
      this.db.prepare('DELETE FROM session_copies WHERE location=? AND thread=?').run(location, thread);
    });
  }
  linkSessionCopy(source, thread, target, copy) {
    this.transaction(() => {
      const find = this.db.prepare('SELECT group_id FROM session_copies WHERE location=? AND thread=?');
      const group = find.get(source, thread)?.group_id ?? randomUUID();
      const save = this.db.prepare('INSERT OR IGNORE INTO session_copies VALUES (?,?,?)');
      save.run(source, thread, group);
      save.run(target, copy, group);
    });
  }
  readSetting(key) {
    const value = this.db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
    const saved = value === undefined ? defaults[key] : JSON.parse(value);
    if (key === 'retention') return Number.isInteger(saved) && saved >= 1 ? Math.min(saved, 7) : defaults.retention;
    return saved;
  }
  get settings() {
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, this.readSetting(key)]));
  }
  get selected() { return this.readSetting('selected') ?? null; }
  get cliProfile() {
    return this.readSetting('mode') === 'global' ? this.selected : this.readSetting('cliAssigned') ?? null;
  }
  select(id) { this.setting('selected', id); this.log('profileSelected'); }
  get profiles() {
    return this.db.prepare('SELECT * FROM profiles ORDER BY position,created').all().map((row) => {
      const { notified, usage, position, ...view } = row;
      const { windows, evidence, resetCredits = null } = decodeUsage(usage);
      return { ...view, windows, resetCredits, blockedScopes: evidence.blockedScopes ?? [],
        state: row.error && row.updated ? 'stale' : usageState(windows, row.updated, Date.now(), evidence) };
    });
  }
  profile(id) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new Error('INVALID_INPUT');
    const result = this.db.prepare('SELECT * FROM profiles WHERE id=?').get(id);
    if (!result) throw new Error('PROFILE_MISSING');
    return result;
  }
  add(input) {
    const { name, color, avatar } = profileFields(input);
    const workspace = input.workspaceId || null;
    if (workspace !== null && (typeof workspace !== 'string' || !uuid.test(workspace))) throw new Error('INVALID_INPUT');
    const id = randomUUID();
    this.db.prepare('INSERT INTO profiles (id,name,color,avatar,position,created,workspaceId) VALUES (?,?,?,?,(SELECT COALESCE(MAX(position),0)+1 FROM profiles),?,?)')
      .run(id, name, color, avatar, Date.now(), workspace?.toLowerCase() ?? null);
    this.log('profileAdded');
    return id;
  }
  edit(id, input) {
    this.profile(id);
    const { name, color, avatar } = profileFields(input);
    this.db.prepare('UPDATE profiles SET name=?, color=?, avatar=? WHERE id=?').run(name, color, avatar, id);
    this.log('profileEdited');
  }
  transaction(callback) {
    this.db.exec('BEGIN IMMEDIATE');
    try { callback(); this.db.exec('COMMIT'); }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  move(id, target) {
    this.profile(id); this.profile(target);
    const ids = this.profiles.map((profile) => profile.id);
    ids.splice(ids.indexOf(id), 1);
    ids.splice(this.profiles.findIndex((profile) => profile.id === target), 0, id);
    const update = this.db.prepare('UPDATE profiles SET position=? WHERE id=?');
    this.transaction(() => ids.forEach((value, index) => update.run(index, value)));
  }
  remove(id) {
    this.profile(id);
    this.transaction(() => {
      this.db.prepare('DELETE FROM profiles WHERE id=?').run(id);
      this.db.prepare('DELETE FROM session_copies WHERE location=?').run(id);
      if (this.selected === id) this.setting('selected', null);
      if (this.readSetting('cliAssigned') === id) this.setting('cliAssigned', null);
      this.log('profileRemoved');
    });
  }
  applyAccount(id, { auth, email, plan }, checked, workspace = null) {
    const previous = this.profile(id);
    const changed = auth !== 'signedIn' || previous.email !== email || previous.plan !== plan || previous.workspaceId !== workspace;
    this.db.prepare('UPDATE profiles SET auth=?, email=?, plan=?, workspaceId=COALESCE(?,workspaceId), checked=? WHERE id=?').run(auth, email, plan, workspace, checked, id);
    if (changed) this.db.prepare("UPDATE profiles SET usage='[]',updated=NULL,notified=NULL WHERE id=?").run(id);
    return previous.auth;
  }
  identity(id) {
    return this.db.prepare('SELECT fingerprint FROM identities WHERE profile=?').get(id)?.fingerprint ?? null;
  }
  resetAttempt(identity) { return this.readSetting('resetAttempt:' + identity); }
  saveResetAttempt(identity, key) {
    if (key) this.setting('resetAttempt:' + identity, key);
    else this.db.prepare('DELETE FROM settings WHERE key=?').run('resetAttempt:' + identity);
  }
  bindIdentity(id, fingerprint, previous) {
    if (previous) {
      if (!this.db.prepare('UPDATE identities SET fingerprint=? WHERE profile=? AND fingerprint=?').run(fingerprint, id, previous).changes) throw new Error('ACCOUNT_MISMATCH');
    } else this.db.prepare('INSERT INTO identities VALUES (?,?)').run(id, fingerprint);
  }
  invalidate(id) {
    this.db.prepare("UPDATE profiles SET auth='unknown',email=NULL,plan=NULL,usage='[]',updated=NULL,notified=NULL WHERE id=?").run(id);
  }
  clearUsage(id) {
    this.db.prepare("UPDATE profiles SET usage='[]',updated=NULL,notified=NULL WHERE id=?").run(id);
  }
  error(id, code) { this.db.prepare('UPDATE profiles SET error=? WHERE id=?').run(code, id); }
  usage(id, windows, now, evidence = {}, resetCredits = null) {
    const previous = this.profile(id);
    const state = usageState(windows, now, now, evidence);
    const old = decodeUsage(previous.usage);
    const oldState = usageState(old.windows, previous.updated, previous.updated, old.evidence);
    const kind = state === 'reached' ? 'limitReached' : state === 'near' ? 'limitNear' :
      state === 'available' && ['near', 'reached'].includes(oldState) ? 'limitRenewed' : null;
    const signature = kind && JSON.stringify([kind, windows.map(({ reset }) => reset)]);
    const notified = state === 'available' ? signature : signature ?? previous.notified;
    const notify = signature && signature !== previous.notified;
    this.transaction(() => {
      this.db.prepare('UPDATE profiles SET usage=?,updated=?,error=NULL,notified=? WHERE id=?')
        .run(JSON.stringify({ windows, evidence, resetCredits }), now, notified, id);
      if (notify) this.log(kind);
    });
    return notify ? kind : null;
  }
  log(kind) {
    this.db.prepare('INSERT INTO activity VALUES (?,?,?)').run(randomUUID(), kind, Date.now());
  }
  prune(now = Date.now()) {
    return this.db.prepare(`DELETE FROM activity WHERE at<? OR (at<? AND kind IN (${localChanges.map(() => '?').join(',')}))`)
      .run(now - this.readSetting('retention') * 86400000, now - localChangeAge, ...localChanges).changes;
  }
  activity() { return this.db.prepare('SELECT * FROM activity ORDER BY at DESC LIMIT 5000').all(); }
  clear() { this.db.exec('DELETE FROM activity'); }
  lease(id, pid) { this.db.prepare('INSERT OR REPLACE INTO leases VALUES (?,?)').run(id, pid); }
  pid(id) {
    for (const { pid } of this.db.prepare('SELECT pid FROM leases WHERE profile=?').all(id)) {
      try { process.kill(pid, 0); return pid; }
      catch (error) {
        if (error.code !== 'ESRCH') return pid;
        this.db.prepare('DELETE FROM leases WHERE profile=? AND pid=?').run(id, pid);
      }
    }
    return null;
  }
  favorite(profile, thread) {
    const match = this.db.prepare('DELETE FROM favorites WHERE profile=? AND thread=?').run(profile, thread);
    if (!match.changes) this.db.prepare('INSERT INTO favorites VALUES (?,?)').run(profile, thread);
  }
  favorites(profile) {
    return new Set(this.db.prepare('SELECT thread FROM favorites WHERE profile=?').all(profile).map(({ thread }) => thread));
  }
}
