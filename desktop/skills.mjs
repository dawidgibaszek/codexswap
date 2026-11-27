import { lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { plainPath } from './platform.mjs';

const maxFile = 1024 * 1024;
const maxTotal = 8 * maxFile;

function portableName(name) {
  return name && name !== '.' && name !== '..' && !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(name)
    && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name);
}

export function skillSource(value) {
  let url;
  try { url = new URL(typeof value === 'string' ? value : ''); } catch { throw new Error('SKILL_LINK'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) throw new Error('SKILL_LINK');
  let parts;
  try { parts = url.pathname.slice(1).replace(/\/$/, '').split('/').map(decodeURIComponent); }
  catch { throw new Error('SKILL_LINK'); }
  if (!parts.every(portableName)) throw new Error('SKILL_LINK');
  const [owner, repo, kind, branch, ...folder] = parts;
  const raw = url.hostname === 'raw.githubusercontent.com';
  if (!raw && url.hostname !== 'github.com') throw new Error('SKILL_LINK');
  const ref = raw ? kind : branch;
  const location = raw ? parts.slice(3) : folder;
  const singleFile = raw || kind === 'blob';
  if (!owner || !repo || !ref || !location.length || (!singleFile && kind !== 'tree')
      || (singleFile && location.pop() !== 'SKILL.md')) throw new Error('SKILL_LINK');
  const name = location.at(-1) ?? repo;
  if (name.startsWith('.')) throw new Error('SKILL_LINK');
  return { owner, repo, ref, location, name, singleFile };
}

async function githubJson(url, signal, request) {
  const response = await request(url, { signal, redirect: 'error', headers: {
    Accept: 'application/vnd.github+json', 'User-Agent': 'CodexSwap',
  } });
  if (!response.ok || !response.body) throw new Error('SKILL_DOWNLOAD');
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxTotal) throw new Error('SKILL_TOO_LARGE');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function listSkills(home, repository = false) {
  const directory = repository ? path.join(home, '.agents', 'skills') : path.join(home, 'skills');
  try { await plainPath(directory, true); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const skills = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    try {
      await plainPath(path.join(directory, entry.name, 'SKILL.md'));
      skills.push(entry.name);
    } catch (error) {
      if (error.code !== 'ENOENT' && error.message !== 'UNSAFE_PATH') throw error;
    }
  }
  return skills.sort((a, b) => a.localeCompare(b));
}

function skillVersion(content) {
  const header = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content)?.[1];
  if (!header) return null;
  const versions = [...header.matchAll(/^version:[ \t]*["']?(\d{1,9}(?:\.\d{1,9}){0,2})["']?[ \t]*(?:#.*)?$/gm)];
  if (versions.length !== 1) return null;
  return versions[0][1].split('.').map(Number);
}

async function canUpdate(installed, incoming) {
  const readVersion = async (folder) => {
    const file = await plainPath(path.join(folder, 'SKILL.md'));
    return (await lstat(file)).size <= maxFile ? skillVersion(await readFile(file, 'utf8')) : null;
  };
  try {
    const current = await readVersion(installed);
    const next = await readVersion(incoming);
    if (!current || !next) return false;
    for (let index = 0; index < 3; index++) {
      const difference = (next[index] ?? 0) - (current[index] ?? 0);
      if (difference) return difference > 0;
    }
  } catch (error) {
    if (error.code !== 'ENOENT' && error.message !== 'UNSAFE_PATH') throw error;
  }
  return false;
}

async function installFiles(home, name, populate, singleFile = false) {
  const directory = path.join(home, 'skills');
  await mkdir(directory, { mode: 0o700 }).catch((error) => { if (error.code !== 'EEXIST') throw error; });
  await plainPath(directory, true);
  const destination = path.join(directory, name);
  const stage = await mkdtemp(path.join(home, '.skill-import-'));
  const incoming = path.join(stage, 'incoming');
  const backup = path.join(stage, 'backup');
  let keepBackup = false;
  try {
    await mkdir(incoming, { mode: 0o700 });
    await populate(async (parts, content) => {
      const file = path.join(incoming, ...parts);
      await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      await writeFile(file, content, { flag: 'wx', mode: 0o600 });
    });
    await plainPath(directory, true);
    const existing = await lstat(destination).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!existing) await rename(incoming, destination);
    else {
      if (!existing.isDirectory() || !await canUpdate(destination, incoming)) throw new Error('SKILL_EXISTS');
      if (singleFile) await rename(path.join(incoming, 'SKILL.md'), path.join(destination, 'SKILL.md'));
      else {
        await rename(destination, backup);
        try {
          await rename(incoming, destination);
        } catch (error) {
          keepBackup = true;
          await rename(backup, destination);
          keepBackup = false;
          throw error;
        }
      }
    }
    return name;
  } finally {
    if (!keepBackup) await rm(stage, { recursive: true, force: true });
  }
}

export async function importSkill(home, value, request = fetch) {
  const source = skillSource(value);
  return installFiles(home, source.name, (write) => downloadSkill(source, request, write), source.singleFile);
}

async function downloadSkill(source, request, write) {
  const base = 'https://api.github.com/repos/' + [source.owner, source.repo].map(encodeURIComponent).join('/');
  const signal = AbortSignal.timeout(30000);
  const read = (relative) => githubJson(base + relative, signal, request).catch((error) => {
    throw new Error(error.message === 'SKILL_TOO_LARGE' ? error.message : 'SKILL_DOWNLOAD');
  });
  const tree = await read('/git/trees/' + encodeURIComponent(source.ref) + '?recursive=1');
  if (tree.truncated || !Array.isArray(tree.tree)) throw new Error('SKILL_TOO_LARGE');
  const prefix = source.location.length ? source.location.join('/') + '/' : '';
  const files = [];
  const seen = new Set();
  let total = 0;
  for (const entry of tree.tree) {
    if (typeof entry.path !== 'string' || !entry.path.startsWith(prefix)) continue;
    const relative = entry.path.slice(prefix.length);
    if (source.singleFile && relative !== 'SKILL.md') continue;
    const parts = relative.split('/');
    if (!parts.every(portableName)) throw new Error('SKILL_FORMAT');
    const key = relative.toLowerCase();
    if (seen.has(key)) throw new Error('SKILL_FORMAT');
    seen.add(key);
    if (entry.type === 'tree' && entry.mode === '040000') continue;
    if (entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode)
        || !/^[a-f0-9]{40}$/.test(entry.sha) || !Number.isSafeInteger(entry.size) || entry.size < 0) {
      throw new Error('SKILL_FORMAT');
    }
    total += entry.size;
    if (entry.size > maxFile || total > maxTotal || files.length >= 48) throw new Error('SKILL_TOO_LARGE');
    files.push({ entry, parts });
  }
  if (!files.some(({ parts }) => parts.join('/') === 'SKILL.md')) throw new Error('SKILL_FORMAT');

  for (const { entry, parts } of files) {
    const blob = await read('/git/blobs/' + entry.sha);
    if (blob.encoding !== 'base64' || typeof blob.content !== 'string') throw new Error('SKILL_FORMAT');
    const content = Buffer.from(blob.content, 'base64');
    if (content.length !== entry.size) throw new Error('SKILL_FORMAT');
    await write(parts, content);
  }
}

export async function importRepositorySkill(home, repository, name) {
  if (typeof name !== 'string' || !portableName(name) || name.startsWith('.')) throw new Error('SKILL_FORMAT');
  const source = path.join(repository, '.agents', 'skills', name);
  await plainPath(path.join(source, 'SKILL.md'));
  return installFiles(home, name, async (write) => {
    let count = 0;
    let total = 0;
    async function copy(parts) {
      const directory = await plainPath(path.join(source, ...parts), true);
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if (!portableName(entry.name)) throw new Error('SKILL_FORMAT');
        const next = [...parts, entry.name];
        if (next.length > 20 || ++count > 128) throw new Error('SKILL_TOO_LARGE');
        if (entry.isDirectory()) { await copy(next); continue; }
        if (!entry.isFile()) throw new Error('SKILL_FORMAT');
        const file = await plainPath(path.join(source, ...next));
        const { size } = await lstat(file);
        total += size;
        if (size > maxFile || total > maxTotal) throw new Error('SKILL_TOO_LARGE');
        const content = await readFile(file);
        if (content.length !== size) throw new Error('SKILL_FORMAT');
        await write(next, content);
      }
    }
    await copy([]);
  });
}

export async function importRepositorySkills(home, repository) {
  const result = { imported: 0, skipped: 0, failed: [] };
  for (const name of await listSkills(repository, true)) {
    try {
      await importRepositorySkill(home, repository, name);
      result.imported++;
    } catch (error) {
      if (error.message === 'SKILL_EXISTS') result.skipped++;
      else result.failed.push(name);
    }
  }
  return result;
}
