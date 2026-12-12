import { access, lstat, realpath, mkdir, open } from 'node:fs/promises';
import { parse } from 'smol-toml';
import { constants } from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const runFile = promisify(execFile);
export const windows = process.platform === 'win32';
export const local = process.env.LOCALAPPDATA;
export const system = process.env.SystemRoot || 'C:\\Windows';
export const systemExe = (name) => path.join(system, 'System32', name);
const exactPath = (a, b) => windows ? a.toLowerCase() === b.toLowerCase() : a === b;
export const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const identifier = /^(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|thr_[a-z0-9]{10,80})$/i;
export const safeString = (value, max = 200) =>
  typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
export async function plainPath(file, directory = false) {
  if (!path.isAbsolute(file) || file.startsWith('\\\\')) throw new Error('UNSAFE_PATH');
  const stat = await lstat(file);
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.isSymbolicLink()
      || !exactPath(await realpath(file), path.normalize(file))) throw new Error('UNSAFE_PATH');
  return file;
}

export async function profileHome(root, id, { checkConfig = true } = {}) {
  if (!uuid.test(id)) throw new Error('INVALID_INPUT');
  await plainPath(root, true);
  const dir = path.join(root, id);
  await mkdir(dir, { mode: 0o700 }).catch((error) => {
    if (error.code !== 'EEXIST') throw error;
  });
  await plainPath(dir, true);
  try {
    await lstat(path.join(dir, 'auth.json'));
    throw new Error('UNEXPECTED_PROFILE_FILE');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (checkConfig) {
    try {
      await checkProfileConfig(dir);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return dir;
}

async function checkProfileConfig(home) {
  const file = path.join(home, 'config.toml');
  await plainPath(file);
  const handle = await open(file, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.nlink !== 1) throw new Error('UNSAFE_PATH');
    if (info.size > 2 * 1024 * 1024) throw new Error('PROFILE_CONFIG_TOO_LARGE');
    const source = await handle.readFile();
    let settings;
    try {
      settings = parse(new TextDecoder('utf-8', { fatal: true }).decode(source), { integersAsBigInt: 'asNeeded' });
    } catch {
      throw new Error('PROFILE_CONFIG_SYNTAX');
    }
    // Codex validates its own settings. Only check options that can redirect account
    // requests, change the credential store, or move state files outside this home.
    const sameLocation = (value, expected) => safeString(value, 32767) && exactPath(path.resolve(home, value), expected);
    const selected = typeof settings.profile === 'string' && settings.profiles?.[settings.profile];
    for (const layer of [settings, selected].filter(Boolean)) {
      const { cli_auth_credentials_store: store, chatgpt_base_url: chatgpt, openai_base_url: openai,
        model_provider: provider, model_providers: providers, sqlite_home: db, log_dir: log,
        experimental_realtime_ws_base_url: realtime } = layer;
      if ((store !== undefined && store !== 'keyring') ||
          (chatgpt !== undefined && !['https://chatgpt.com/backend-api', 'https://chatgpt.com/backend-api/'].includes(chatgpt)) ||
          (openai !== undefined && !['https://api.openai.com/v1', 'https://api.openai.com/v1/'].includes(openai)) ||
          (provider !== undefined && provider !== 'openai') || (providers && Object.hasOwn(providers, 'openai')) ||
          (db !== undefined && !sameLocation(db, home)) ||
          (log !== undefined && !sameLocation(log, path.join(home, 'log'))) || realtime !== undefined) {
        throw new Error('PROFILE_CONFIG_ISOLATION');
      }
    }
  } finally { await handle.close(); }
}

export async function executable(name, candidates) {
  for await (const bin of executables(name, candidates)) return bin;
  return null;
}

export async function* executables(name, candidates, searchPath = process.env.PATH || '') {
  const seen = new Set();
  for (const candidate of [...candidates, ...searchPath.split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir)).map((dir) => path.join(dir, name))]) {
    if (!candidate) continue;
    try {
      const target = await realpath(candidate);
      if (windows && path.extname(target).toLowerCase() !== '.exe') continue;
      const key = windows ? target.toLowerCase() : target;
      if (seen.has(key)) continue;
      await access(target, constants.X_OK);
      if (!(await lstat(target)).isFile()) continue;
      seen.add(key);
      yield target;
    } catch { /* Continue with the next installation location. */ }
  }
}

export function codexEnvironment(home) {
  const allowed = /^(SystemRoot|SystemDrive|windir|ComSpec|PATH|PATHEXT|USERPROFILE|USERNAME|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|TEMP|TMP|HOME|USER|LOGNAME|SHELL|LANG|LC_.*|TERM|DISPLAY|WAYLAND_DISPLAY|DBUS_SESSION_BUS_ADDRESS|XDG_RUNTIME_DIR|XDG_DATA_HOME)$/i;
  return { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => allowed.test(key))), CODEX_HOME: home };
}

export const privacyOptions = [
  '-c', 'analytics.enabled=false',
  '-c', 'feedback.enabled=false',
  '-c', 'otel.exporter="none"',
  '-c', 'otel.trace_exporter="none"',
  '-c', 'otel.metrics_exporter="none"',
];
export const codexOptions = ['-c', 'cli_auth_credentials_store="keyring"', ...privacyOptions];

const clientProcessNames = {
  cli: /^codex(?![-_ .]?manager(?:[-_ .]|$))(?:[-_ .].+)?$/i,
  ide: /^code(?: - insiders|-insiders)?$/i,
  desktop: /^(?:chatgpt|openai\.codex|codex[- ]desktop)$/i,
};

export async function scanProcesses(ignorePid) {
  try {
    const { stdout } = windows
      ? await runFile(systemExe('tasklist.exe'), ['/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 5000 })
      : await runFile('/bin/ps', ['-A', '-o', 'comm='], { timeout: 5000 });
    const names = stdout.split(/\r?\n/).flatMap((line) => {
      if (!windows) return [path.basename(line.trim()).toLowerCase()];
      const [, name, , pid] = line.split('"');
      return name && (ignorePid === undefined || Number(pid) !== ignorePid) ? [name.toLowerCase()] : [];
    });
    return Object.fromEntries(Object.entries(clientProcessNames).map(([key, pattern]) => [
      key, names.some((name) => pattern.test(name.replace(/\.exe$/, ''))),
    ]));
  } catch {
    return { cli: null, ide: null, desktop: null };
  }
}

export async function closeCodexClients() {
  if (!windows) throw new Error('CLOSE_CLIENTS_FAILED');
  const codexNames = [clientProcessNames.cli.source, clientProcessNames.desktop.source].join('|');
  const ideNames = clientProcessNames.ide.source;
  try {
    await runFile(systemExe('WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `$ErrorActionPreference = 'Stop'
       $session = (Get-Process -Id $PID).SessionId
       $codexNames = '${codexNames}'
       $allNames = '${codexNames}|${ideNames}'
       function Find-Clients($pattern) {
         Get-Process | Where-Object { $_.SessionId -eq $session -and $_.ProcessName -match $pattern }
       }
       $clients = @(Find-Clients $allNames)
       if ($clients.Count) {
         Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CodexClientWindows {
  private delegate bool WindowCallback(IntPtr window, IntPtr parameter);
  [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] private static extern IntPtr GetWindow(IntPtr window, uint command);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int processId);
  [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
  public static bool RequestClose(int[] processIds) {
    const uint owner = 4;
    const uint close = 0x0010;
    bool posted = false;
    EnumWindows(delegate (IntPtr window, IntPtr parameter) {
      int processId;
      GetWindowThreadProcessId(window, out processId);
      if (Array.IndexOf(processIds, processId) >= 0 && IsWindowVisible(window) && GetWindow(window, owner) == IntPtr.Zero) {
        posted |= PostMessage(window, close, IntPtr.Zero, IntPtr.Zero);
      }
      return true;
    }, IntPtr.Zero);
    return posted;
  }
}
'@
         if ([CodexClientWindows]::RequestClose([int[]]@($clients.Id))) {
           $deadline = [DateTime]::UtcNow.AddSeconds(5)
           do { Start-Sleep -Milliseconds 200 }
           while ([DateTime]::UtcNow -lt $deadline -and @($clients | Where-Object { -not $_.HasExited }).Count)
         }
       }
       for ($attempt = 0; $attempt -lt 3; $attempt++) {
         $remaining = @(Find-Clients $codexNames)
         if ($remaining.Count -eq 0) { break }
         $remaining | Stop-Process -Force -ErrorAction SilentlyContinue
         Start-Sleep -Milliseconds 300
       }`,
    ], { windowsHide: true, timeout: 18000, maxBuffer: 32768 });
  } catch {
    throw new Error('CLOSE_CLIENTS_FAILED');
  }
  return scanProcesses();
}

export async function checkDirectoryAcl(directory) {
  if (!windows) return null;
  try {
    const { stdout } = await runFile(systemExe('WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `$ErrorActionPreference = 'Stop'
       $acl = Get-Acl -LiteralPath $env:CODEX_MANAGER_AUDIT_PATH
       $rules = $acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier])
       $write = [System.Security.AccessControl.FileSystemRights] 'WriteData, AppendData, DeleteSubdirectoriesAndFiles, Delete, ChangePermissions, TakeOwnership'
       $broad = $rules | Where-Object {
         $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -in @('S-1-1-0','S-1-5-11','S-1-5-32-545') -and
         ($_.FileSystemRights -band $write) -ne 0
       }
       if ($broad) { 'REVIEW' } else { 'CLEAR' }`,
    ], { windowsHide: true, timeout: 5000, maxBuffer: 4096,
      env: { ...codexEnvironment(directory), CODEX_MANAGER_AUDIT_PATH: directory } });
    if (stdout.trim() === 'CLEAR') return true;
    if (stdout.trim() === 'REVIEW') return false;
    return null;
  } catch { return null; }
}

export function windowsArgument(value) {
  if (typeof value !== 'string' || value.includes('\0')) throw new Error('INVALID_INPUT');
  if (!value.length) return '""';
  if (!/[\s"]/.test(value)) return value;
  let quoted = '"';
  let slashes = 0;
  for (const char of value) {
    if (char === '\\') slashes++;
    else if (char === '"') {
      quoted += '\\'.repeat(slashes * 2 + 1) + '"';
      slashes = 0;
    } else {
      quoted += '\\'.repeat(slashes) + char;
      slashes = 0;
    }
  }
  return quoted + '\\'.repeat(slashes * 2) + '"';
}

export async function launch(exe, args = [], options = {}) {
  const child = spawn(exe, args, { ...options, shell: false, detached: true, stdio: 'ignore' });
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve);
    child.on('error', reject);
  });
  child.unref();
  return child.pid;
}

export async function launchConsole(exe, args = [], options = {}) {
  if (!windows) throw new Error('TERMINAL_UNAVAILABLE');
  const cwd = options.cwd ?? process.cwd();
  if (typeof exe !== 'string' || !path.isAbsolute(exe) || exe.includes('\0') ||
      typeof cwd !== 'string' || !path.isAbsolute(cwd) || cwd.includes('\0') || !Array.isArray(args)) {
    throw new Error('INVALID_INPUT');
  }
  const commandLine = [exe, ...args].map(windowsArgument).join(' ');
  if (commandLine.length >= 32767) throw new Error('INVALID_INPUT');
  const env = {
    ...(options.env ?? process.env),
    CODEX_MANAGER_LAUNCH_EXE: exe,
    CODEX_MANAGER_LAUNCH_CMD: commandLine,
    CODEX_MANAGER_LAUNCH_CWD: cwd,
  };
  let stdout;
  try {
    ({ stdout } = await runFile(systemExe('WindowsPowerShell/v1.0/powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `$ErrorActionPreference = 'Stop'
       $exe = $env:CODEX_MANAGER_LAUNCH_EXE
       $cmd = $env:CODEX_MANAGER_LAUNCH_CMD
       $cwd = $env:CODEX_MANAGER_LAUNCH_CWD
       Remove-Item Env:CODEX_MANAGER_LAUNCH_EXE, Env:CODEX_MANAGER_LAUNCH_CMD, Env:CODEX_MANAGER_LAUNCH_CWD -ErrorAction SilentlyContinue
       Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class CodexConsoleProcess {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  private struct STARTUPINFO {
    public int cb;
    public string lpReserved, lpDesktop, lpTitle;
    public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
    public short wShowWindow, cbReserved2;
    public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
  }
  [StructLayout(LayoutKind.Sequential)]
  private struct PROCESS_INFORMATION {
    public IntPtr hProcess, hThread;
    public int dwProcessId, dwThreadId;
  }
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
  private static extern bool CreateProcessW(
    string lpApplicationName, StringBuilder lpCommandLine,
    IntPtr lpProcessAttributes, IntPtr lpThreadAttributes,
    bool bInheritHandles, uint dwCreationFlags,
    IntPtr lpEnvironment, string lpCurrentDirectory,
    ref STARTUPINFO lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);
  [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);
  public static int Start(string exe, string commandLine, string workingDirectory) {
    const int STARTF_USESHOWWINDOW = 0x00000001;
    const short SW_SHOWNORMAL = 1;
    const uint CREATE_NEW_CONSOLE = 0x00000010;
    var startup = new STARTUPINFO();
    startup.cb = Marshal.SizeOf(startup);
    startup.dwFlags = STARTF_USESHOWWINDOW;
    startup.wShowWindow = SW_SHOWNORMAL;
    PROCESS_INFORMATION process;
    var mutableCommandLine = new StringBuilder(commandLine);
    if (!CreateProcessW(exe, mutableCommandLine, IntPtr.Zero, IntPtr.Zero, false,
        CREATE_NEW_CONSOLE, IntPtr.Zero, workingDirectory, ref startup, out process)) {
      throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    CloseHandle(process.hThread);
    CloseHandle(process.hProcess);
    return process.dwProcessId;
  }
}
'@
       [CodexConsoleProcess]::Start($exe, $cmd, $cwd)`,
    ], { windowsHide: true, timeout: 10000, maxBuffer: 4096, env }));
  } catch {
    throw new Error('OPEN_FAILED');
  }
  const pid = Number(stdout.trim());
  if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('OPEN_FAILED');
  return pid;
}

export function allowedLoginUrl(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\x00-\x20\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return ['https://auth.openai.com', 'https://chatgpt.com'].includes(url.origin) && !url.username && !url.password;
  } catch { return false; }
}
