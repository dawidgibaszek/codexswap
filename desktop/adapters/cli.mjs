import { homedir } from 'node:os';
import { lstat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { codexEnvironment, codexOptions, executable, launch, local, plainPath, runFile, systemExe, uuid, windows } from '../platform.mjs';

export async function detect() {
  const bin = await executable(windows ? 'codex.exe' : 'codex', [
    local && path.join(local, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
  ]);
  if (!bin) return { detected: false };
  try {
    const { stdout } = await runFile(bin, ['--version'], { timeout: 5000, windowsHide: true, env: codexEnvironment(homedir()) });
    const version = stdout.match(/\bcodex-cli (\d+\.\d+\.\d+(?:[-+][\w.-]+)?)/)?.[1];
    return { detected: true, version, supported: windows && version === '0.172.0', bin };
  } catch {
    return { detected: true, supported: false, bin };
  }
}

export async function open(bin, home, cwd, sessionId) {
  if (!windows) throw new Error('TERMINAL_UNAVAILABLE');
  if (sessionId && !uuid.test(sessionId)) throw new Error('INVALID_INPUT');
  return launch(systemExe('conhost.exe'), [bin, ...codexOptions, ...(sessionId ? ['resume', sessionId] : [])],
    { cwd, env: codexEnvironment(home) });
}

export function openLocalHistory(bin) {
  if (!windows) throw new Error('TERMINAL_UNAVAILABLE');
  const configuredHome = process.env.CODEX_HOME;
  const home = configuredHome && path.isAbsolute(configuredHome) ? configuredHome : path.join(homedir(), '.codex');
  return launch(systemExe('conhost.exe'), [bin, 'resume', '--all'], { cwd: homedir(), env: codexEnvironment(home) });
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
