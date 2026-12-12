import { homedir } from 'node:os';
import { access, lstat, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import semver from 'semver';
import { codexEnvironment, codexOptions, executables, launchConsole, local, plainPath, runFile, uuid, windows } from '../platform.mjs';

async function npmCodex(prefix) {
  const arch = process.arch;
  if (arch !== 'x64' && arch !== 'arm64') return [];
  const pkg = path.join(prefix, 'node_modules', '@openai', 'codex');
  const entry = path.join(pkg, 'bin', 'codex.js');
  try { await access(entry); } catch { return []; }
  const target = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
  let platformPackage = pkg;
  try { platformPackage = path.dirname(createRequire(entry).resolve(`@openai/codex-win32-${arch}/package.json`)); }
  catch { /* Older npm installations ship the binary in the main package. */ }
  return [path.join(platformPackage, 'vendor', target, 'bin', 'codex.exe'),
    path.join(platformPackage, 'vendor', target, 'codex', 'codex.exe')];
}

async function cliVersion(bin) {
  try {
    const { stdout } = await runFile(bin, ['--version'], {
      timeout: 5000, maxBuffer: 16384, windowsHide: true, env: codexEnvironment(homedir()),
    });
    const version = stdout.match(/^codex-cli (\S+)\s*$/m)?.[1];
    return semver.valid(version) ? version : undefined;
  } catch {
    return undefined;
  }
}

export async function detect({ localAppData = local, appData = process.env.APPDATA, searchPath = process.env.PATH || '' } = {}) {
  const candidates = [];
  if (windows) {
    if (localAppData) candidates.push(path.join(localAppData, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'));
    const prefixes = new Set([appData && path.join(appData, 'npm'), ...searchPath.split(path.delimiter)]
      .filter((dir) => dir && path.isAbsolute(dir)));
    candidates.push(...(await Promise.all([...prefixes].map(npmCodex))).flat());
  }
  const bins = await Array.fromAsync(executables(windows ? 'codex.exe' : 'codex', candidates, searchPath));
  if (!bins.length) return { detected: false };
  const versions = await Promise.all(bins.map(cliVersion));
  let newest = null;
  for (const [index, version] of versions.entries()) {
    if (version && (!newest || semver.gt(version, newest.version))) newest = { bin: bins[index], version };
  }
  return { detected: true, supported: windows && !!newest, ...(newest ?? { bin: bins[0] }) };
}

export async function open(bin, home, cwd, sessionId) {
  if (!windows) throw new Error('TERMINAL_UNAVAILABLE');
  if (sessionId && !uuid.test(sessionId)) throw new Error('INVALID_INPUT');
  return launchConsole(bin, [...codexOptions, ...(sessionId ? ['resume', sessionId] : [])],
    { cwd, env: codexEnvironment(home) });
}

export function openLocalHistory(bin) {
  if (!windows) throw new Error('TERMINAL_UNAVAILABLE');
  const configuredHome = process.env.CODEX_HOME;
  const home = configuredHome && path.isAbsolute(configuredHome) ? configuredHome : path.join(homedir(), '.codex');
  return launchConsole(bin, ['resume', '--all'], { cwd: homedir(), env: codexEnvironment(home) });
}

export async function sharedCliHome(profileRoot, create = true) {
  const configuredHome = process.env.CODEX_HOME;
  if (configuredHome && !path.isAbsolute(configuredHome)) throw new Error('UNSAFE_PATH');
  const home = path.normalize(configuredHome || path.join(homedir(), '.codex'));
  const relative = path.relative(profileRoot, home);
  if (!relative || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..')) throw new Error('UNSAFE_PATH');
  await plainPath(path.dirname(home), true);
  if (create) await mkdir(home, { mode: 0o700 }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  await plainPath(home, true);
  for (const name of ['config.toml', 'auth.json']) {
    const file = path.join(home, name);
    try {
      const stat = await lstat(file);
      if (stat.nlink > 1) throw new Error('UNSAFE_PATH');
      await plainPath(file);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return home;
}

export async function sharedStoreConfig(server, home, requireKeyring = true) {
  const { config, layers } = await server.request('config/read', { includeLayers: true });
  if (!config || (requireKeyring && config.cli_auth_credentials_store !== 'keyring') ||
      config.chatgpt_base_url !== 'https://chatgpt.com/backend-api/' ||
      (config.model_provider && config.model_provider !== 'openai') || !Array.isArray(layers)) {
    throw new Error('SHARED_CONFIG_UNSUPPORTED');
  }
  const user = layers.find((layer) => layer?.name?.type === 'user' && layer.name.profile == null);
  const authored = layers.filter((layer) => layer?.name && !layer.disabledReason && layer.name.type !== 'sessionFlags');
  const setting = (key) => authored.find((layer) => layer.config?.[key] !== undefined);
  const configured = setting('cli_auth_credentials_store');
  const base = setting('chatgpt_base_url')?.config.chatgpt_base_url;
  const provider = setting('model_provider')?.config.model_provider;
  if (!user?.version || !user.name.file ||
      path.relative(path.join(home, 'config.toml'), user.name.file) !== '' ||
      (base !== undefined && base !== 'https://chatgpt.com/backend-api/' && base !== 'https://chatgpt.com/backend-api') ||
      (provider !== undefined && provider !== 'openai') ||
      (requireKeyring && configured && configured.config.cli_auth_credentials_store !== 'keyring' && configured !== user &&
      configured.name.type !== 'system')) {
    throw new Error('SHARED_CONFIG_UNSUPPORTED');
  }
  return { keyring: configured?.config.cli_auth_credentials_store === 'keyring', version: user.version };
}
