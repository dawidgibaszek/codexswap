import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { plainPath, safeString, uuid } from './platform.mjs';

const DAY = 86400000;
const HEAD = 256 * 1024;
const TAIL = 4 * 1024 * 1024;
const rollout = /^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-([0-9a-f-]{36})\.jsonl$/i;

async function readPart(file, offset, length) {
  const data = Buffer.alloc(length);
  const { bytesRead } = await file.read(data, 0, length, offset);
  return data.toString('utf8', 0, bytesRead);
}

async function readSession(fileName, id, now) {
  await plainPath(fileName);
  const file = await open(fileName, 'r');
  try {
    const info = await file.stat();
    if (!info.isFile() || info.nlink !== 1) return [];
    const head = await readPart(file, 0, Math.min(info.size, HEAD));
    const end = head.indexOf('\n');
    if (end < 0) return [];
    const meta = JSON.parse(head.slice(0, end));
    if (meta.type !== 'session_meta' || meta.payload?.id !== id) return [];
    const workspace = meta.payload.creator_account_id;
    const offset = Math.max(0, info.size - TAIL);
    const tail = await readPart(file, offset, info.size - offset);
    const samples = new Map();
    // Parse only the session header and structured quota events. Other rows can contain chat content.
    for (const line of tail.slice(offset ? tail.indexOf('\n') + 1 : 0).split('\n')) {
      const prefix = line.slice(0, 256);
      if (!prefix.includes('"event_msg"') || !prefix.includes('"token_count"')) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      if (event.type !== 'event_msg' || event.payload?.type !== 'token_count') continue;
      const limits = event.payload.rate_limits;
      const at = Date.parse(event.timestamp);
      if (!limits || !Number.isFinite(at) || at > now || now - at > 7 * DAY) continue;
      const scope = limits.limit_id ?? 'codex';
      if (!scope || !safeString(scope, 120)) continue;
      for (const window of [limits.primary, limits.secondary]) {
        const used = window?.used_percent;
        const minutes = window?.window_minutes;
        const reset = window?.resets_at * 1000;
        if (!Number.isFinite(used) || used < 0 || used > 100 || !Number.isSafeInteger(minutes) || minutes <= 0 ||
            !Number.isSafeInteger(reset) || reset <= now || reset > at + (minutes + 1) * 60000) continue;
        const key = JSON.stringify([scope, minutes, Math.floor(reset / 60000)]);
        if (used < 80) samples.delete(key);
        else samples.set(key, { session: id, workspace: uuid.test(workspace) ? workspace : null,
          scope, minutes, used, at, reset });
      }
    }
    return [...samples.values()];
  } finally { await file.close(); }
}

export async function recentSessionUsage(home, now = Date.now()) {
  const files = [];
  // Rollouts are organized by creation date. Limit I/O when a home has years of history.
  for (let day = 0; day < 8; day++) {
    const date = new Date(now - day * DAY).toISOString().slice(0, 10).split('-');
    const dir = path.join(home, 'sessions', ...date);
    try {
      await plainPath(dir, true);
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        const id = rollout.exec(entry.name)?.[1];
        if (entry.isFile() && uuid.test(id)) files.push({ name: path.join(dir, entry.name), id });
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const recent = [];
  for (const file of files.sort((a, b) => b.name.localeCompare(a.name)).slice(0, 100)) {
    try { recent.push({ ...file, modified: (await stat(file.name)).mtimeMs }); } catch { /* Removed during scan. */ }
  }
  const readings = [];
  for (const file of recent.sort((a, b) => b.modified - a.modified).slice(0, 12)) {
    try { readings.push(...await readSession(file.name, file.id, now)); } catch { /* Partial or unsupported rollout. */ }
  }
  return readings.sort((a, b) => b.at - a.at).slice(0, 12);
}
