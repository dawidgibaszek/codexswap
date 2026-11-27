import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { executable, launch, local, safeString, windows } from '../platform.mjs';

export async function detect() {
  const locations = (process.env.PATH || '').split(path.delimiter).filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.resolve(dir, '..', 'Code.exe'));
  const bin = await executable(windows ? 'Code.exe' : 'code', [
    local && path.join(local, 'Programs', 'Microsoft VS Code', 'Code.exe'), ...locations,
  ]);
  if (!bin) return { detected: false };
  let version, extension;
  try {
    const host = windows ? path.dirname(bin) : path.dirname(path.dirname(bin));
    const versions = [host, ...(await readdir(host)).filter((name) => /^[a-f0-9]{8,40}$/.test(name)).map((name) => path.join(host, name))];
    for (const directory of versions) {
      try {
        const value = JSON.parse(await readFile(path.join(directory, 'resources', 'app', 'package.json'), 'utf8')).version;
        if (safeString(value, 48)) { version = value; break; }
      } catch { /* Continue with the next known VS Code layout. */ }
    }
  } catch { /* Portable layouts can differ. */ }
  try {
    const folder = path.join(homedir(), '.vscode', 'extensions');
    const installed = JSON.parse(await readFile(path.join(folder, 'extensions.json'), 'utf8'));
    const value = installed.find((entry) => entry.identifier?.id?.toLowerCase() === 'openai.chatgpt')?.version;
    if (safeString(value, 48)) extension = value;
  } catch { /* Some installations do not have a local extension index. */ }
  return { detected: true, bin, version, extension };
}

export const open = (bin, { home, project } = {}) => home
  ? launch(bin, project ? ['--reuse-window', project] : ['--reuse-window'], { env: { ...process.env, CODEX_HOME: home } })
  : launch(bin);
