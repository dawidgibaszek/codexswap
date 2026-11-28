import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, net, Notification, protocol, safeStorage, session, shell, Tray } from 'electron';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { Store } from './store.mjs';
import { Manager } from './service.mjs';
import { checkUpdate, downloadUpdate } from './update.mjs';
import packageInfo from '../package.json' with { type: 'json' };
import { checkDirectoryAcl, closeCodexClients, plainPath } from './platform.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const entry = 'app://manager/index.html';
const icon = path.join(base, 'resources', 'icon.png');
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'";
const validErrors = new Set([
  'UPDATE_CHECK_FAILED', 'UPDATE_ASSET_INVALID', 'UPDATE_DOWNLOAD_FAILED', 'UPDATE_LAUNCH_FAILED', 'UPDATE_UNAVAILABLE',
  'SKILL_LINK', 'SKILL_DOWNLOAD', 'SKILL_EXISTS', 'SKILL_FORMAT', 'SKILL_TOO_LARGE',
  'BUSY', 'INVALID_INPUT', 'PROFILE_MISSING', 'CLIENT_MISSING', 'CLI_UNSUPPORTED', 'SESSION_ACTIVE', 'CHAT_OPEN',
  'SESSION_MISSING', 'SESSION_DELETE_ACTIVE', 'SESSION_CONTEXT_EMPTY', 'SESSION_HISTORY_TOO_LARGE', 'SESSION_TRANSFERRED_OPEN_FAILED',
  'DESKTOP_ACCOUNT_MISMATCH', 'LOGIN_REQUIRED', 'LOGIN_TIMEOUT', 'LOGIN_FAILED', 'LOGIN_RESPONSE_INVALID', 'LOGIN_DEVICE_FAILED',
  'LOGIN_UNCONFIRMED', 'ACCOUNT_MISMATCH', 'CODEX_UNAVAILABLE', 'CODEX_REQUEST_FAILED', 'CODEX_TIMEOUT', 'UNSAFE_PATH',
  'UNEXPECTED_PROFILE_FILE', 'PROFILE_CONFIG_UNSUPPORTED', 'PROFILE_CONFIG_SYNTAX', 'PROFILE_CONFIG_ISOLATION',
  'PROFILE_CONFIG_TOO_LARGE', 'TERMINAL_UNAVAILABLE', 'OPEN_FAILED',
  'RESET_RESULT_UNKNOWN', 'USAGE_OWNER_MISMATCH',
  'SHARED_PROCESS_SCAN_FAILED', 'SHARED_CONFIG_UNSUPPORTED', 'SHARED_ACCOUNT_MISMATCH', 'SHARED_CONFIG_SAVE_FAILED', 'SHARED_BROWSER_REQUIRED',
  'IDE_PROFILE_UNSUPPORTED', 'IDE_ALREADY_RUNNING', 'DESKTOP_HOME_MISMATCH', 'DESKTOP_ALREADY_RUNNING', 'CLOSE_CLIENTS_FAILED',
]);
const notificationText = {
  en: { limitNear: 'A Codex profile is approaching its limit.', limitReached: 'A Codex profile has reached its limit.',
    limitRenewed: 'A Codex profile has capacity again.', authRequired: 'A Codex profile requires sign-in.', test: 'Windows notifications are working.' },
  pl: { limitNear: 'Profil Codexa zbliża się do limitu.', limitReached: 'Profil Codexa osiągnął limit.',
    limitRenewed: 'Limit profilu Codexa został odnowiony.', authRequired: 'Profil Codexa wymaga logowania.', test: 'Powiadomienia Windows działają.' },
};
let window, manager, tray, profileRoot;
const notifications = new Set();
let quitting = false;
let availableUpdate;
app.setAppUserModelId('local.codexmanager.desktop');
app.commandLine.appendSwitch('disable-background-networking');
const developmentData = app.commandLine.getSwitchValue('user-data-dir');
if (!app.isPackaged && path.isAbsolute(developmentData)) app.setPath('userData', developmentData);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: false } }]);

function show(route) {
  if (!window || window.isDestroyed()) return;
  window.show();
  window.focus();
  if (route) window.webContents.send('manager:navigate', route);
}

function refreshMenu() {
  if (!tray) return;
  const view = manager.view();
  const profile = view.profiles.find((item) => item.id === view.cliProfile);
  const names = { cli: 'Codex CLI', ide: 'VS Code', desktop: 'Codex Desktop' };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Codex Manager', click: () => show('Overview') },
    { label: (profile?.name ?? '—').replaceAll('&', '&&'), enabled: false },
    ...view.clients.map((item) => ({ label: names[item.key] + (item.detected ? ' ✓' : ' —'), enabled: false })),
    { label: view.profiles.filter((item) => item.state === 'reached').length + ' at limit', enabled: false },
    { label: 'Accounts', click: () => show('Accounts') },
    { label: 'Usage', click: () => show('Usage') },
    { label: 'Refresh', click: () => manager.run('refresh').catch(() => show('Usage')) },
    { label: 'Pause monitoring', enabled: view.settings.monitoring, click: () => void manager.run('pause') },
    { label: 'Settings', click: () => show('Settings') },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function setTray(enabled) {
  if (enabled && !tray) {
    tray = new Tray(icon);
    tray.setToolTip('Codex Manager');
    tray.on('click', () => show());
  } else if (!enabled && tray) {
    tray.destroy();
    tray = null;
  }
  refreshMenu();
}

const system = {
  checkUpdate: async () => {
    if (!app.isPackaged || process.platform !== 'win32' || process.arch !== 'x64') return { enabled: false };
    availableUpdate = await checkUpdate(packageInfo.version);
    return { enabled: true, version: availableUpdate?.version ?? null };
  },
  installUpdate: async () => {
    const update = availableUpdate;
    if (!update) throw new Error('UPDATE_UNAVAILABLE');
    const polish = manager.store.readSetting('language') === 'pl';
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', title: 'CodexSwap', noLink: true, defaultId: 0, cancelId: 0,
      message: polish ? 'Zainstalować CodexSwap ' + update.version + '?' : 'Install CodexSwap ' + update.version + '?',
      detail: polish ? 'Aplikacja pobierze instalator z GitHuba i zamknie się po jego uruchomieniu. Instalator jest niepodpisany.'
        : 'The app will download the installer from GitHub and close after launching it. The installer is unsigned.',
      buttons: polish ? ['Później', 'Pobierz i zainstaluj'] : ['Later', 'Download and install'],
    });
    if (response !== 1) return false;
    await downloadUpdate(update, (file) => shell.openPath(file));
    setImmediate(() => app.quit());
    return true;
  },
  openLogin: (url) => shell.openExternal(url),
  openDesktopThread: (threadId) => shell.openExternal('codex://threads/' + threadId),
  closeCodexClients,
  confirmCloseClients: async () => {
    const polish = manager.store.readSetting('language') === 'pl';
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Codex Manager', noLink: true, cancelId: 0, defaultId: 0,
      message: polish ? 'Zamknąć procesy Codexa i VS Code?' : 'Close Codex processes and VS Code?',
      detail: polish
        ? 'Manager poprosi VS Code o zamknięcie okien. Zakończy pozostałe procesy Codexa, w tym CLI, Desktop i serwery w tle. Trwające zadania lub rozmowy mogą zostać przerwane. Zapisz najpierw swoją pracę.'
        : 'Manager will ask VS Code to close its windows and end remaining Codex processes, including CLI, Desktop and background servers. Running tasks or chats may be interrupted. Save your work first.',
      buttons: polish ? ['Anuluj', 'Zamknij procesy'] : ['Cancel', 'Close processes'],
    });
    return response === 1;
  },
  confirmDeleteSession: async ({ name, cwd, id }, owner) => {
    const polish = manager.store.readSetting('language') === 'pl';
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Codex Manager', noLink: true, cancelId: 0, defaultId: 0,
      message: polish ? 'Trwale usunąć tę sesję z komputera?' : 'Permanently delete this session from this computer?',
      detail: [name || cwd, owner, id, polish
        ? 'Usunięcie dotyczy wybranego lokalnego zapisu. Powiązane kopie na innych kontach można usunąć osobno.'
        : 'This deletes the selected local record. You can delete linked copies on other accounts separately.'].join('\n'),
      buttons: polish ? ['Anuluj', 'Usuń sesję'] : ['Cancel', 'Delete session'],
    });
    return response === 1;
  },
  confirmResetCredit: async ({ name, email, workspaceId }, retry) => {
    const polish = manager.store.readSetting('language') === 'pl';
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', title: 'CodexSwap', noLink: true, cancelId: 0, defaultId: 0,
      message: retry ? (polish ? 'Sprawdzić wynik próby resetu?' : 'Check the reset attempt?')
        : (polish ? 'Wykorzystać jeden ręczny reset limitu?' : 'Use one manual limit reset?'),
      detail: [name, email, workspaceId, retry
        ? (polish ? 'Codex ponowi to samo żądanie. Ponowienie może wykorzystać jeden reset, jeśli poprzednia próba nie została wykonana.'
          : 'Codex will retry the same request. A reset may be used if the first attempt did not complete.')
        : (polish ? 'Reset odnowi limity kwalifikujące się do resetu i zużyje jeden dostępny reset.'
          : 'This renews eligible limit windows and uses one available reset.')].filter(Boolean).join('\n'),
      buttons: polish ? ['Anuluj', retry ? 'Sprawdź wynik' : 'Wykorzystaj reset'] : ['Cancel', retry ? 'Check result' : 'Use reset'],
    });
    return response === 1;
  },
  confirmShared: async ({ name, email, plan, workspaceId }, configureKeyring, browserExpected) => {
    const polish = manager.store.readSetting('language') === 'pl';
    const description = polish
      ? 'Codex zapisze logowanie dla kolejnych uruchomień klientów korzystających z tego samego katalogu Codexa.'
      : 'Codex will update sign-in for the next launch of clients using the same Codex folder.';
    const browser = browserExpected ? polish
      ? ' W przeglądarce wybierz wskazane konto i obszar roboczy.'
      : ' Choose the indicated account and workspace in the browser.' : '';
    const change = configureKeyring ? polish
      ? ' Zapis do magazynu systemowego może usunąć dotychczasowy plik logowania Codexa. Manager zmieni ustawienie magazynu po potwierdzeniu wybranego konta.'
      : ' Saving to the system store can remove the existing Codex login file. Manager will change the storage setting once it verifies the selected account.' : '';
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', title: 'Codex Manager', noLink: true, cancelId: 0, defaultId: 0,
      message: (polish ? 'Zaktualizować wspólne logowanie Codexa?' : 'Update shared Codex sign-in?'),
      detail: [[name, email, plan].filter(Boolean).join(' · '), 'ChatGPT workspace · ' + workspaceId, description + browser + change].join('\n\n'),
      buttons: polish ? ['Anuluj', 'Kontynuuj'] : ['Cancel', 'Continue'],
    });
    return response === 1;
  },
  openFolder: async (file) => { if (await shell.openPath(file)) throw new Error('OPEN_FAILED'); },
  copyText: (text) => clipboard.writeText(text),
  chooseDirectory: async () => (await dialog.showOpenDialog(window, {
    title: 'Codex project', properties: ['openDirectory', 'dontAddToRecent'],
  })).filePaths[0],
  exportActivity: async (activity) => {
    const { filePath } = await dialog.showSaveDialog(window, {
      defaultPath: 'codex-manager-activity.json', filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (filePath) await writeFile(filePath, JSON.stringify(activity, null, 2), { flag: 'wx', mode: 0o600 });
  },
  notify: (kind, account) => {
    const language = manager.store.readSetting('language');
    if (!Notification.isSupported() || !notificationText[language]?.[kind]) return false;
    return new Promise((resolve) => {
      const notification = new Notification({
        title: account ? 'Codex Manager · ' + account : 'Codex Manager', body: notificationText[language][kind], icon,
      });
      notifications.add(notification);
      const cleanup = () => notifications.delete(notification);
      const timeout = setTimeout(() => { cleanup(); resolve(false); }, 5000);
      const finish = (shown) => { clearTimeout(timeout); resolve(shown); };
      notification.once('show', () => {
        finish(true);
        const expiry = setTimeout(cleanup, 300000);
        expiry.unref();
      });
      notification.once('failed', () => { cleanup(); finish(false); });
      notification.once('close', () => { cleanup(); finish(false); });
      notification.once('click', () => {
        cleanup();
        finish(true);
        show(kind === 'authRequired' ? 'Accounts' : kind === 'test' ? 'Automation' : 'Usage');
      });
      try { notification.show(); }
      catch { cleanup(); finish(false); }
    });
  },
  startup: (openAtLogin) => {
    if (!app.isPackaged) throw new Error('OPEN_FAILED');
    app.setLoginItemSettings({ openAtLogin });
  },
  tray: setTray,
  check: async () => {
    let profilePaths = true;
    try { await plainPath(profileRoot, true); } catch { profilePaths = false; }
    const preferences = window.webContents.getLastWebPreferences();
    return { at: Date.now(), profilePaths, renderer: preferences.sandbox === true &&
      preferences.contextIsolation === true && preferences.nodeIntegration === false,
      credentialSystem: safeStorage.isEncryptionAvailable(), localOrigin: window.webContents.getURL() === entry,
      permissions: profilePaths ? await checkDirectoryAcl(profileRoot) : null };
  },
};

async function boot() {
  const userData = app.getPath('userData');
  await mkdir(userData, { recursive: true, mode: 0o700 });
  await plainPath(userData, true);
  profileRoot = path.join(userData, 'profiles');
  await mkdir(profileRoot, { recursive: true, mode: 0o700 });
  await plainPath(profileRoot, true);
  const file = path.join(userData, 'manager.sqlite');
  for (const name of [file, file + '-wal', file + '-shm']) {
    try { await plainPath(name); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  manager = new Manager(new Store(file), profileRoot, system);
  manager.store.prune();
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    if (url.host !== 'manager' || request.method !== 'GET' ||
        !/^\/(?:index\.html|assets\/[A-Za-z0-9_.-]+)$/.test(url.pathname)) return new Response(null, { status: 404 });
    const response = await net.fetch(pathToFileURL(path.join(base, 'dist', url.pathname.slice(1))).href);
    const headers = new Headers(response.headers);
    headers.set('Content-Security-Policy', csp);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(response.body, { status: response.status, headers });
  });
  const local = session.defaultSession;
  local.setPermissionCheckHandler(() => false);
  local.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  local.on('will-download', (event) => event.preventDefault());
  local.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_details, callback) => callback({ cancel: true }));
  Menu.setApplicationMenu(null);
  window = new BrowserWindow({
    title: 'Codex Manager', width: 1280, height: 820, minWidth: 590, minHeight: 530, backgroundColor: '#09090b',
    icon, show: false,
    webPreferences: {
      preload: path.join(base, 'desktop', 'preload.cjs'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, webSecurity: true, devTools: !app.isPackaged, webviewTag: false,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  window.webContents.on('will-attach-webview', (event) => event.preventDefault());
  window.on('close', (event) => {
    if (!quitting && tray && manager.store.readSetting('minimize')) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('minimize', () => {
    if (tray && manager.store.readSetting('minimize')) window.hide();
  });
  window.once('ready-to-show', () => window.show());
  manager.on('change', (view) => {
    if (!window.isDestroyed()) window.webContents.send('manager:state', view);
    refreshMenu();
  });
  manager.on('chat', (chat) => {
    if (!window.isDestroyed()) window.webContents.send('manager:chat', chat);
  });
  ipcMain.handle('manager:run', async (event, action, data) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame ||
        event.senderFrame.url !== entry || typeof action !== 'string' || action.length > 32) return { error: 'INVALID_INPUT' };
    try { return { value: await manager.run(action, data) }; }
    catch (error) {
      if (['SHARED_CLIENTS_RUNNING', 'CLOSE_CLIENTS_INCOMPLETE'].includes(error?.message)) {
        const blockingClients = ['cli', 'ide', 'desktop'].filter((key) => error.blockingClients?.includes(key));
        return { error: error.message, blockingClients };
      }
      return { error: validErrors.has(error?.message) ? error.message : 'OPERATION_FAILED' };
    }
  });
  await window.loadURL(entry);
  setTray(manager.store.readSetting('tray'));
  manager.startMonitoring();
  manager.run('scan').catch(() => {});
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => show());
  app.whenReady().then(boot).catch(() => {
    dialog.showErrorBox('Codex Manager', 'Could not open the local database or load the application.');
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; manager?.stop(); });
}
