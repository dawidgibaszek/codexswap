export const routes = ['Overview', 'Accounts', 'Integrations', 'Usage', 'Sessions', 'Automation', 'Activity', 'Security', 'Settings', 'Skills'] as const;
export type Route = typeof routes[number];
export const colors = ['indigo', 'teal', 'sky', 'orange', 'pink', 'amber'] as const;
export type ClientKey = 'cli' | 'ide' | 'desktop';
export type LimitState = 'available' | 'near' | 'reached' | 'stale' | 'unknown';
export type Profile = {
  id: string; name: string; avatar: string; color: string; email: string | null; plan: string | null; workspaceId?: string | null;
  auth: 'unknown' | 'signedOut' | 'signedIn' | 'reauth'; windows: UsageWindow[]; state: LimitState;
  checked: number | null; updated: number | null; created: number; running: boolean; error: string | null; blockedScopes?: string[];
  resetCredits?: number | null; resetPending?: boolean;
};
export type UsageWindow = { key: string; used: number; minutes: number | null; reset: number | null; scope?: string };
export type StandardReading = {
  status: 'ready'; email: string | null; plan: string | null; workspaceId: string; profileId: string | null;
  updated: number; windows: UsageWindow[]; state: LimitState; blockedScopes: string[];
  resetCredits?: number | null; resetPending?: boolean;
};
type StandardUsage = { status: 'error'; error: string } | { status: 'signedOut' } | StandardReading;
export type Client = { key: ClientKey; detected: boolean | null; running: boolean | null; version: string | null; extension: string | null; supported: boolean };
export type Session = { id: string; source?: string; name?: string; cwd: string; updatedAt: number; status: string; favorite: boolean; canResume: boolean };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; text: string };
export type ChatApproval = {
  token: string; kind: 'command' | 'files'; command: string; cwd: string; host: string;
  root: string; files: string[]; reason: string; canAccept: boolean;
};
export type Chat = {
  id: string; thread: string; revision: number; account: string; project: string; title?: string; model: string;
  models: { id: string; label: string }[] | null;
  running: boolean; stopping: boolean; interruptible: boolean; disconnected: boolean; more: boolean;
  notice: 'disconnected' | 'failed' | 'interrupted' | 'unsupported' | null;
  messages: ChatMessage[]; approvals: ChatApproval[];
};
export type Event = { id: string; kind: string; at: number };
export const settingsDefaults = {
  theme: 'dark', language: 'en', monitoring: false, frequency: 300, retention: 7,
  noticeNear: true, noticeReached: true, noticeReset: false, noticeAuth: true,
  tray: false, minimize: false, startup: false, mode: 'global',
} as const;
export type Settings = { -readonly [K in keyof typeof settingsDefaults]: typeof settingsDefaults[K] extends number
  ? number : typeof settingsDefaults[K] extends boolean ? boolean : string };
export type Snapshot = {
  standardUsage?: StandardUsage | null;
  sessionUsage?: { session: string; workspace: string | null; scope: string; minutes: number; used: number; at: number; reset: number }[];
  profiles: Profile[]; clients: Client[]; settings: Settings; activity: Event[];
  selected: string | null; cliProfile: string | null; lastScan: number | null; lastSync: number | null;
  login: { profile: string; stage: string; target: 'profile' | 'shared'; device?: { code: string; url: string } } | null;
  busy: string | null; refreshingUsage?: boolean;
  security: { at: number; profilePaths: boolean; renderer: boolean; credentialSystem: boolean; localOrigin: boolean; permissions: boolean | null } | null;
};
export type Fields = { name: string; color: string; avatar: string; workspaceId?: string };
export type Payload = Record<string, string | number | boolean | undefined>;
export type Reply = { value?: unknown; error?: string; blockingClients?: ClientKey[] };
export type Bridge = {
  run: (action: string, data?: Payload) => Promise<Reply>;
  watch: (callback: (snapshot: Snapshot) => void) => () => void;
  navigate: (callback: (route: string) => void) => () => void;
  watchChat?: (callback: (chat: Chat) => void) => () => void;
};
declare global { interface Window { manager?: Bridge } }

export const clientNames = { cli: 'Codex CLI', ide: 'Codex for VS Code', desktop: 'Codex Desktop' };
export const blank: Snapshot = {
  profiles: [], clients: (['cli', 'ide', 'desktop'] as const).map((key) => ({
    key, detected: null, running: null, version: null, extension: null, supported: false,
  })),
  selected: null, cliProfile: null, lastScan: null, lastSync: null, busy: null, login: null, activity: [], security: null,
  settings: { ...settingsDefaults },
};

export function nextReset(profiles: Profile[], now = Date.now()) {
  const resets = profiles.filter((p) => p.state !== 'stale')
    .flatMap((p) => p.windows).flatMap((w) => w.reset && w.reset > now ? [w.reset] : []);
  return resets.length ? Math.min(...resets) : null;
}

export function relative(time: number | null, language = 'en', now = Date.now()) {
  if (time === null) return '—';
  const delta = time - now;
  const abs = Math.abs(delta);
  const [divisor, unit] = abs >= 86400000 ? [86400000, 'day'] as const
    : abs >= 3600000 ? [3600000, 'hour'] as const : [60000, 'minute'] as const;
  return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(Math.round(delta / divisor), unit);
}

export function formatDate(time: number | null, language = 'en') {
  return time === null ? '—' : new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
}

export function matches(profile: Profile, search: string) {
  return [profile.name, profile.email, profile.plan, profile.workspaceId].some((field) => field?.toLowerCase().includes(search.trim().toLowerCase()));
}

export const eventNames: Record<string, [string, string]> = {
  clientDetected: ['Client detected', 'Wykryto klienta'], clientLost: ['Client disconnected', 'Utracono integrację'],
  limitReached: ['Usage limit reached', 'Osiągnięto limit'], limitNear: ['Approaching usage limit', 'Zbliża się limit'],
  limitRenewed: ['Usage capacity renewed', 'Odnowiono limit'], authRequired: ['Sign-in required', 'Wymagane logowanie'],
  resetCreditUsed: ['Manual limit reset used', 'Wykorzystano ręczny reset limitu'],
  synced: ['Usage synchronized', 'Zsynchronizowano limity'], syncFailed: ['Usage sync had errors', 'Błędy synchronizacji limitów'],
  profileSelected: ['Active profile changed', 'Zmieniono aktywny profil'], profileAdded: ['Profile added', 'Dodano profil'],
  profileRemoved: ['Profile removed', 'Usunięto profil'], profileEdited: ['Profile updated', 'Zmieniono profil'],
  operationFailed: ['Operation failed', 'Operacja nie powiodła się'], diagnostics: ['Integrations scanned', 'Sprawdzono integracje'],
  loginCompleted: ['Sign-in verified', 'Potwierdzono logowanie'], loginCanceled: ['Sign-in canceled', 'Anulowano logowanie'],
  securityChecked: ['Security check completed', 'Ukończono kontrolę bezpieczeństwa'],
  clientOpened: ['Client opened', 'Otwarto klienta'], sessionResumed: ['Session resumed', 'Wznowiono sesję'],
  settingsChanged: ['Settings updated', 'Zapisano ustawienia'],
  sharedLoginCompleted: ['Standard CLI login verified', 'Potwierdzono konto zwykłego CLI'],
  cliAssigned: ['Default CLI profile changed', 'Zmieniono domyślny profil CLI'],
};

export const errors: Record<string, [string, string]> = {
  CHAT_OPEN: ['Close the open chat tabs for this account first.', 'Najpierw zamknij otwarte karty czatu dla tego konta.'],
  UPDATE_CHECK_FAILED: ['Could not check GitHub for updates.', 'Nie udało się sprawdzić aktualizacji na GitHubie.'],
  UPDATE_ASSET_INVALID: ['Could not verify the Windows installer.', 'Nie udało się zweryfikować instalatora Windows.'],
  UPDATE_DOWNLOAD_FAILED: ['Could not download the installer.', 'Nie udało się pobrać instalatora.'],
  UPDATE_LAUNCH_FAILED: ['Could not start the installer.', 'Nie udało się uruchomić instalatora.'],
  UPDATE_UNAVAILABLE: ['No update is ready to install.', 'Brak aktualizacji gotowej do instalacji.'],
  SKILL_LINK: ['Enter a GitHub folder or SKILL.md link.', 'Podaj link do katalogu na GitHubie lub do pliku SKILL.md.'],
  SKILL_DOWNLOAD: ['Could not download the skill from GitHub. Check the link and try again.', 'Nie udało się pobrać skilla z GitHuba. Sprawdź link i spróbuj ponownie.'],
  SKILL_EXISTS: ['This skill already exists and a newer version could not be confirmed.', 'Ten skill już istnieje i nie można potwierdzić nowszej wersji.'],
  SKILL_FORMAT: ['The folder needs a SKILL.md file and files with Windows-compatible names.', 'Katalog musi zawierać plik SKILL.md i pliki o nazwach obsługiwanych przez Windows.'],
  SKILL_TOO_LARGE: ['The skill or its repository exceeds the import limits.', 'Skill lub jego repozytorium przekracza limity importu.'],
  BUSY: ['Another operation is in progress.', 'Trwa inna operacja.'],
  INVALID_INPUT: ['Check the entered values and try again.', 'Sprawdź wprowadzone wartości i spróbuj ponownie.'],
  CLI_UNSUPPORTED: ['This operation requires a working Codex CLI installation on Windows.', 'Ta operacja wymaga działającej instalacji Codex CLI w systemie Windows.'],
  SESSION_DELETE_ACTIVE: ['Close the active Codex session before deleting it.', 'Zamknij aktywną sesję Codexa, aby ją usunąć.'],
  SESSION_ACTIVE: ['Close the running CLI window or wait for the active session to finish.', 'Zamknij otwartą konsolę CLI albo poczekaj na zakończenie aktywnej sesji.'],
  SESSION_CONTEXT_EMPTY: ['This session has no saved text messages to share.', 'W tej sesji brakuje zapisanych wiadomości tekstowych do przekazania.'],
  SESSION_HISTORY_TOO_LARGE: ['This conversation is too large to transfer in one operation.', 'Ta rozmowa jest za duża, aby przenieść ją w jednej operacji.'],
  SESSION_TRANSFERRED_OPEN_FAILED: ['The copy was saved. Open the destination client and find it in its history.', 'Kopia została zapisana. Otwórz klienta docelowego i odszukaj ją w historii.'],
  DESKTOP_ACCOUNT_MISMATCH: ['Set shared sign-in to the selected account before opening this conversation in Codex Desktop.', 'Ustaw wspólne logowanie na wybrane konto przed otwarciem tej rozmowy w Codex Desktop.'],
  LOGIN_REQUIRED: ['Sign in to this profile first.', 'Najpierw zaloguj się do tego profilu.'],
  LOGIN_TIMEOUT: ['Sign-in timed out. Start again from the profile menu.', 'Upłynął czas logowania. Ponów próbę z menu profilu.'],
  LOGIN_FAILED: ['Codex reported a sign-in failure.', 'Codex zgłosił błąd logowania.'],
  LOGIN_DEVICE_FAILED: ['Device sign-in failed. Check that device code login is enabled in your ChatGPT security settings or allowed by your workspace administrator.',
    'Logowanie kodem nie powiodło się. Sprawdź, czy logowanie kodem urządzenia jest włączone w ustawieniach bezpieczeństwa ChatGPT lub dozwolone przez administratora obszaru roboczego.'],
  LOGIN_UNCONFIRMED: ['Codex could not verify the sign-in.', 'Codex nie potwierdził logowania.'],
  ACCOUNT_MISMATCH: ['This profile belongs to a different account or workspace. Use the original account or create a new profile.', 'Ten profil należy do innego konta lub obszaru roboczego. Użyj pierwotnego konta albo utwórz nowy profil.'],
  SHARED_CLIENTS_RUNNING: ['Clients are still running, possibly in the background. Close them before updating shared sign-in.', 'Klienci nadal działają, także w tle. Zamknij ich przed aktualizacją wspólnego logowania.'],
  SHARED_PROCESS_SCAN_FAILED: ['Could not check which clients are running. Try again.', 'Nie udało się sprawdzić uruchomionych klientów. Spróbuj ponownie.'],
  SHARED_BROWSER_REQUIRED: ['This account requires authorization for shared sign-in. In Use selected account, choose browser sign-in if you want to authorize it.', 'To konto wymaga autoryzacji wspólnego logowania. W oknie Użyj wybranego konta możesz wybrać logowanie w przeglądarce.'],
  IDE_PROFILE_UNSUPPORTED: ['Opening an account requires a local VS Code installation with the Codex extension.', 'Otwarcie profilu wymaga lokalnej instalacji VS Code z rozszerzeniem Codex.'],
  IDE_ALREADY_RUNNING: ['Close VS Code before opening the selected account. An open window keeps its current Codex environment.', 'Zamknij VS Code przed otwarciem wybranego konta. Otwarte okno zachowuje swoje obecne środowisko Codexa.'],
  DESKTOP_HOME_MISMATCH: ['Codex Desktop for Windows uses the default .codex folder. This Manager uses a custom CODEX_HOME.', 'Codex Desktop na Windows używa domyślnego katalogu .codex. Ten Manager korzysta z własnego CODEX_HOME.'],
  DESKTOP_ALREADY_RUNNING: ['Close Codex Desktop before opening it with the verified shared sign-in.', 'Zamknij Codex Desktop przed uruchomieniem go z potwierdzonym wspólnym logowaniem.'],
  CLOSE_CLIENTS_FAILED: ['Windows could not close the Codex processes. Check the running applications and try again.', 'Windows nie mógł zamknąć procesów Codexa. Sprawdź uruchomione aplikacje i spróbuj ponownie.'],
  CLOSE_CLIENTS_INCOMPLETE: ['Some processes are still running. Check for save prompts or applications that started again.', 'Część procesów nadal działa. Sprawdź, czy aplikacja czeka na zapis plików albo uruchomiła się ponownie.'],
  SHARED_CONFIG_UNSUPPORTED: ['The standard CLI uses a custom or managed authentication configuration. The shared login is unavailable.', 'Zwykły CLI korzysta z niestandardowej lub zarządzanej konfiguracji uwierzytelniania. Zmiana wspólnego logowania jest niedostępna.'],
  SHARED_ACCOUNT_MISMATCH: ['The browser signed in to a different account or workspace. Check the standard CLI login and retry with the selected account.', 'Przeglądarka zalogowała inne konto lub obszar roboczy. Sprawdź logowanie zwykłego CLI i ponów próbę z wybranym kontem.'],
  SHARED_CONFIG_SAVE_FAILED: ['Could not save the Codex credential store setting. Check the configuration and try again.', 'Nie udało się zapisać ustawienia magazynu poświadczeń Codexa. Sprawdź konfigurację i spróbuj ponownie.'],
  CODEX_UNAVAILABLE: ['The Codex App Server disconnected.', 'Codex App Server rozłączył się.'],
  CODEX_TIMEOUT: ['Codex took too long to respond.', 'Codex nie odpowiedział w wyznaczonym czasie.'],
  CODEX_REQUEST_FAILED: ['Codex rejected the request. Check the client and system credential store.', 'Codex odrzucił żądanie. Sprawdź klienta i magazyn poświadczeń.'],
  UNEXPECTED_PROFILE_FILE: ['The managed profile contains an unexpected auth.json.', 'W katalogu zarządzanego profilu wykryto nieoczekiwany plik auth.json.'],
  PROFILE_CONFIG_UNSUPPORTED: ['The installed Codex rejected a setting in config.toml. Check the file with Codex Doctor.', 'Zainstalowany Codex odrzucił ustawienie w config.toml. Sprawdź plik poleceniem codex doctor.'],
  PROFILE_CONFIG_SYNTAX: ['The profile’s config.toml has invalid TOML syntax or is not valid UTF-8.', 'Plik config.toml profilu ma błąd składni TOML lub nie jest zapisany w UTF-8.'],
  PROFILE_CONFIG_ISOLATION: ['Config changes the managed account’s credential store, service endpoint, or storage paths.', 'Konfiguracja zmienia magazyn poświadczeń, adres usługi lub lokalizację danych zarządzanego konta.'],
  PROFILE_CONFIG_TOO_LARGE: ['The profile’s config.toml exceeds 2 MiB.', 'Plik config.toml profilu przekracza 2 MiB.'],
  USAGE_OWNER_MISMATCH: ['Usage belongs to a different account or workspace.', 'Odczyt dotyczy innego konta lub obszaru roboczego.'],
  RESET_RESULT_UNKNOWN: ['Codex did not confirm the result. Use Check result to retry the same request.', 'Codex nie potwierdził wyniku. Użyj przycisku Sprawdź wynik, aby ponowić to samo żądanie.'],
  USAGE_UNAVAILABLE: ['Unable to read usage. Retry the refresh.', 'Nie udało się odczytać limitów. Ponów odświeżenie.'],
  UNSAFE_PATH: ['The selected path could not be verified.', 'Nie udało się zweryfikować ścieżki.'],
  OPEN_FAILED: ['The system could not open this item.', 'System nie mógł otworzyć tego elementu.'],
  CLIENT_MISSING: ['The client is unavailable.', 'Klient jest niedostępny.'],
};
