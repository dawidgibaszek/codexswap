import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { version } from '../package.json';
import {
  Activity, ArrowDownUp, ArrowRight, ArrowUpRight, Bell, Blocks, ChartNoAxesCombined, Check,
  ChevronRight, CircleAlert, Clock3, CodeXml, Command, Copy, Download, Ellipsis, ExternalLink, Folder, LayoutGrid,
  List, ListFilter, LockKeyhole, Menu, MessageSquare, Monitor, Moon, Plus, RefreshCw, Search, Settings2, ShieldCheck,
  SlidersHorizontal, Sun, Terminal, UserRoundCheck, UsersRound, X, Zap,
} from 'lucide-react';
import '@fontsource-variable/geist';
import './style.css';
import { WindowBar } from './UsageWindowBar';
import { Sessions } from './Sessions';
import { ChatWorkspace } from './ChatWorkspace';
import { Skills } from './Skills';
import { UsageDashboard } from './UsageDashboard';
import { accountOption, ResetCredits } from './AccountUsage';
import {
  blank, clientNames, colors, errors, eventNames, formatDate, matches, nextReset, relative,
  routes, type Chat, type Client, type ClientKey, type Event, type Fields, type Payload, type Profile, type Route,
  type LimitState, type Settings, type Snapshot, type StandardReading,
} from './model';

const navIcons = [LayoutGrid, UsersRound, Monitor, ChartNoAxesCombined, Folder, Zap, Activity, ShieldCheck, Settings2, Blocks];
const routePl = ['Przegląd', 'Konta', 'Integracje', 'Limity', 'Sesje', 'Automatyzacja', 'Historia', 'Bezpieczeństwo', 'Ustawienia', 'Skille'];
const clientIcons = { cli: Terminal, ide: CodeXml, desktop: Monitor };
type Text = (en: string, pl: string) => string;
type Send = (action: string, data?: Payload) => Promise<unknown>;
type SharedAction = 'sharedLogin' | 'openProfileDesktop';
type Overlay = { type: 'profile'; profile?: Profile } | { type: 'remove'; profile: Profile } |
  { type: 'launch' | 'useAccount'; id: string } | { type: 'shareSession'; id: string; thread: string; target: string; client: ClientKey | 'chat' } |
  { type: 'chatAccount'; target: string; session?: { source: string; thread: string } } |
  { type: 'diagnose'; key: ClientKey } | { type: 'command' } | { type: 'clear' } | null;
const stateText: Record<LimitState | Profile['auth'], [string, string]> = {
  available: ['Available', 'Dostępny'], near: ['Near limit', 'Blisko limitu'], reached: ['Limit reached', 'Osiągnięto limit'],
  stale: ['Stale data', 'Dane nieaktualne'], unknown: ['Unknown', 'Nieznany'],
  signedIn: ['Signed in', 'Zalogowany'], signedOut: ['Signed out', 'Wylogowany'], reauth: ['Sign-in required', 'Wymagane logowanie'],
};

function Logo() { return <span className="logo" aria-hidden="true"><CodeXml size={21}/></span>; }

function QuotaNotice({ reading, t }: { reading: Pick<Profile, 'state' | 'windows' | 'blockedScopes'>; t: Text }) {
  return <>
    {reading.state === 'reached' && !reading.windows.some((w) => !w.scope && w.used === 100) &&
      <p className="quiet">{t('Codex reports a usage restriction even with capacity in the displayed windows.', 'Codex zgłasza blokadę mimo zapasu w widocznych oknach.')}</p>}
    {reading.blockedScopes?.map((scope) => <small key={scope}>{scope} · {t('Limit reached', 'Osiągnięto limit')}</small>)}
  </>;
}
function Badge({ children, tone = 'neutral' }: { children: React.ReactNode; tone?: string }) {
  return <span className={'badge ' + tone}><i/>{children}</span>;
}
function Avatar({ profile }: { profile: Profile }) {
  return <span className={'avatar ' + profile.color}>{profile.avatar || profile.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()}</span>;
}
function Empty({ icon: Icon, title, body, children }: { icon: typeof Activity; title: string; body: string; children?: React.ReactNode }) {
  return <div className="empty panel"><div className="empty-icon"><Icon size={21}/></div><strong>{title}</strong><p>{body}</p>{children}</div>;
}
function Section({ title, caption, action }: { title: string; caption?: string; action?: React.ReactNode }) {
  return <div className="section-head"><div><h2>{title}</h2>{caption && <p>{caption}</p>}</div>{action}</div>;
}
function Modal({ title, close, children, wide }: { title: string; close: () => void; children: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  return <dialog ref={ref} className={wide ? 'wide-dialog' : undefined} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }}
    onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div className="modal"><div className="modal-head"><h2>{title}</h2><button className="icon-btn" aria-label="Close / Zamknij" onClick={close}><X size={18}/></button></div>{children}</div>
  </dialog>;
}
function ProfileMenu({ p, t, send, edit, remove, sessions, launch, cli }: {
  p: Profile; t: Text; send: Send; edit: () => void; remove: () => void; sessions: () => void; launch: () => void; cli: boolean;
}) {
  return <details className="context" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}>
    <summary className="icon-btn" aria-label={t('Profile actions', 'Opcje profilu')}><Ellipsis size={17}/></summary>
    <div className="context-menu" onClick={(e) => { (e.currentTarget.parentElement as HTMLDetailsElement).open = false; }}>
      <button onClick={edit}>{t('Edit profile', 'Edytuj profil')}</button>
      <button onClick={sessions}>{t('Recent sessions', 'Ostatnie sesje')}</button>
      <button disabled={!cli || p.running} onClick={() => void send('login', { id: p.id })}>{p.auth === 'signedIn' ? t('Sign in again', 'Zaloguj ponownie') : t('Sign in with OpenAI', 'Zaloguj przez OpenAI')}</button>
      <button disabled={!cli || p.auth !== 'signedIn'} onClick={() => void send('sharedLogin', { id: p.id })}>{t('Update shared sign-in', 'Zaktualizuj wspólne logowanie')}</button>
      <button disabled={!cli} onClick={() => void send('refresh', { id: p.id })}>{t('Refresh usage', 'Odśwież limity')}</button>
      <button disabled={!cli || p.auth !== 'signedIn'} onClick={launch}>{t('Open new CLI session', 'Otwórz nową sesję CLI')}</button>
      <button className="danger-text" disabled={p.running} onClick={remove}>{t('Remove profile', 'Usuń profil')}</button>
    </div>
  </details>;
}
function ProfileCard({ p, selected, t, language, send, edit, remove, sessions, launch, select, cli, reorder, loginDisabled, loginBusy, resetControl }: {
  p: Profile; selected: boolean; t: Text; language: string; send: Send; edit: () => void; remove: () => void; sessions: () => void; launch: () => void; select: () => void; cli: boolean; reorder?: boolean; loginDisabled: boolean;
  loginBusy: boolean; resetControl: React.ReactNode;
}) {
  const status = p.auth === 'reauth' ? 'reauth' : p.state;
  return <article className={'panel profile-card' + (selected ? ' selected' : '')} draggable={reorder}
    onDragStart={(e) => { e.dataTransfer.setData('text/x-profile', p.id); e.dataTransfer.effectAllowed = 'move'; }}
    onDragOver={(e) => { if (reorder && e.dataTransfer.types.includes('text/x-profile')) e.preventDefault(); }}
    onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData('text/x-profile'); if (id && id !== p.id) void send('move', { id, target: p.id }); }}>
    <div className="profile-head"><Avatar profile={p}/><div className="truncate"><h3>{p.name}</h3><p>{p.email || t('No account email', 'Brak e-maila')}</p></div>
      <ProfileMenu p={p} t={t} send={send} edit={edit} remove={remove} sessions={sessions} launch={launch} cli={cli}/>
    </div>
    <div className="profile-meta"><Badge tone={status === 'reached' ? 'red' : ['near', 'reauth', 'stale'].includes(status) ? 'amber' : status === 'available' ? 'green' : 'neutral'}>{t(...stateText[status])}</Badge>
      {p.plan && <span className="plan">{p.plan}</span>}{selected && <span className="selected-tag">{t('Selected', 'Wybrany')}</span>}</div>
    <div className="profile-meters">
      <QuotaNotice reading={p} t={t}/>
      {p.windows.length ? p.windows.map((w) => <WindowBar key={w.key} window={w} stale={p.state === 'stale'} t={t} language={language}/>)
        : <div className="quiet"><CircleAlert size={15}/>{p.error === 'USAGE_OWNER_MISMATCH' ? t('Usage belongs to a different account or workspace', 'Odczyt dotyczy innego konta lub obszaru roboczego') : p.auth === 'reauth' ? t('Reconnect to see usage', 'Zaloguj się, aby sprawdzić limity') : t('Usage data unavailable', 'Dane o limitach niedostępne')}</div>}
    </div>
    {resetControl}
    {p.error && <small className="profile-error">{t(...(errors[p.error] ?? errors.USAGE_UNAVAILABLE))}</small>}
    {p.auth === 'signedIn' && <button className="btn profile-launch" disabled={!cli} onClick={launch}><Terminal size={16}/>{t('Open new CLI session', 'Otwórz nową sesję CLI')}<ChevronRight size={16}/></button>}
    <div className="profile-foot"><span title={formatDate(p.updated, language)}><Clock3 size={13}/>{relative(p.updated, language)}</span>
      {p.auth !== 'signedIn' ? <div className="profile-login-actions">
        <button disabled={loginDisabled} className="text-btn" title={t('Copy sign-in link', 'Skopiuj link do logowania')}
          onClick={() => void send('copyLoginLink', { id: p.id })}><Copy size={13}/>{t('Copy link', 'Kopiuj link')}</button>
        <button disabled={loginDisabled || loginBusy} className="text-btn" title={t('Sign in with a device code', 'Zaloguj się kodem urządzenia')}
          onClick={() => void send('deviceLogin', { id: p.id })}>{t('Other computer', 'Inny komputer')}</button>
        <button disabled={loginDisabled} className="text-btn" onClick={() => void send('login', { id: p.id })}>{t('Sign in', 'Zaloguj')}<ChevronRight size={13}/></button>
      </div>
        : <button className="text-btn" onClick={select}>{selected ? t('Use account', 'Użyj konta') : t('Select account', 'Wybierz konto')}</button>}</div>
    {p.workspaceId && <details className="profile-workspace"><summary>ChatGPT workspace</summary><code>{p.workspaceId}</code></details>}
  </article>;
}
function ClientCard({ client, selected, t, inspect, open }: { client: Client; selected?: Profile; t: Text; inspect: () => void; open: () => void }) {
  const Icon = clientIcons[client.key];
  return <article className="panel client-card">
    <div className="client-top"><span className={'client-icon ' + client.key}><Icon size={19}/></span><Badge tone={client.detected ? 'green' : 'neutral'}>
      {client.detected === true ? t('Detected', 'Wykryto') : client.detected === false ? t('Not detected', 'Nie wykryto') : t('Not checked', 'Niesprawdzony')}</Badge></div>
    <h3>{clientNames[client.key]}</h3><p>{client.version ? 'v' + client.version : t('Version unknown', 'Wersja nieznana')}
      {client.extension ? ' · ' + t('Extension', 'Rozszerzenie') + ' ' + client.extension : ''}</p>
    <div className="client-state"><span><i className={client.running ? 'green-dot' : ''}/>{client.running === true ? t('Running', 'Działa') : client.running === false ? t('Inactive', 'Nieaktywny') : t('Status unknown', 'Stan nieznany')}</span>
      {client.key === 'cli' && selected && <span className="truncate" title={selected.name}>{selected.name}</span>}</div>
    <div className="client-actions"><button className="text-btn" onClick={inspect}><SlidersHorizontal size={14}/>{t('Diagnostics', 'Diagnostyka')}</button>
      <button className="text-btn" onClick={open} disabled={!client.detected || (client.key === 'cli' && (!client.supported || !selected))}>{t('Open', 'Otwórz')}<ArrowUpRight size={14}/></button></div>
  </article>;
}
function Events({ events, t, language }: { events: Event[]; t: Text; language: string }) {
  return <div className="panel event-list">{events.map((event) => <div key={event.id}>
    <span className={'event-icon ' + (event.kind === 'limitReached' ? 'red' : '')}>{event.kind.startsWith('limit') ? <Bell size={15}/> : <Activity size={15}/>}</span>
    <strong>{t(...(eventNames[event.kind] || ['Local event', 'Zdarzenie lokalne']))}</strong><time title={formatDate(event.at, language)}>{relative(event.at, language)}</time>
  </div>)}</div>;
}

function App() {
  const bridge = window.manager;
  const [real, setReal] = useState<Snapshot>(blank);
  const [loading, setLoading] = useState(!!bridge);
  const [route, setRoute] = useState<Route>('Overview');
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [toast, setToast] = useState<{ text: string; error?: boolean; browserAction?: SharedAction } | null>(null);
  const [mobile, setMobile] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('manual');
  const [table, setTable] = useState(false);
  const [query, setQuery] = useState('');
  const [sessionProfile, setSessionProfile] = useState('all');
  const [launchHistory, setLaunchHistory] = useState('all');
  const [sessionRevision, setSessionRevision] = useState(0);
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [availableVersion, setAvailableVersion] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [testingNotification, setTestingNotification] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState('');
  const [activityQuery, setActivityQuery] = useState('');
  const [activityOrder, setActivityOrder] = useState('new');
  const [activityType, setActivityType] = useState('all');
  const snapshot = real;
  const standard = snapshot.standardUsage?.status === 'ready' ? snapshot.standardUsage : null;
  const { profiles, clients, settings, lastScan, lastSync, activity, selected, cliProfile, busy, login, security } = snapshot;
  const current = profiles.find((p) => p.id === cliProfile);
  const launchingProfile = overlay?.type === 'launch' ? profiles.find((p) => p.id === overlay.id) : undefined;
  const usingAccount = overlay?.type === 'useAccount' ? profiles.find((p) => p.id === overlay.id) : undefined;
  const sharingSession = overlay?.type === 'shareSession' ? overlay : null;
  const chatAccount = overlay?.type === 'chatAccount' ? overlay : null;
  const activeCli = profiles.filter((p) => p.running);
  const language = settings.language;
  const t: Text = (en, pl) => language === 'pl' ? pl : en;
  const languageRef = useRef(language);
  languageRef.current = language;
  const cli = !!clients.find((client) => client.key === 'cli')?.supported;
  const profileLabel = profiles.some((p) => p.id === sessionProfile) ? sessionProfile : 'all';
  const shareTargets = profiles.filter((p) => p.auth === 'signedIn');
  const chatTargets = shareTargets.filter((p) => !p.running);
  const newSessionProfile = profileLabel === 'all'
    ? shareTargets.find((profile) => profile.id === selected) ?? shareTargets[0]
    : shareTargets.find((profile) => profile.id === profileLabel);
  const availableSessionClients = {
    cli, chat: cli && !!bridge?.watchChat,
    ide: cli && clients.some((client) => client.key === 'ide' && client.detected && !!client.extension),
    desktop: cli && clients.some((client) => client.key === 'desktop' && client.detected),
  };
  const limitCount = profiles.filter((p) => p.state === 'reached').length;
  const availableCount = profiles.filter((p) => ['available', 'near'].includes(p.state)).length;
  const signedCount = profiles.filter((p) => p.auth === 'signedIn').length;
  const showToast = (text: string, error = false, browserAction?: SharedAction) => setToast({ text, error, browserAction });
  const navigate = (next: Route) => { setRoute(next); setMobile(false); setOverlay(null); };
  const saveChat = (chat: Chat, add = false) => setChats((current) => {
    const existing = current.find((item) => item.id === chat.id);
    if (!existing) return add ? [...current, chat] : current;
    return chat.revision > existing.revision ? current.map((item) => item.id === chat.id ? chat : item) : current;
  });

  useEffect(() => {
    if (!bridge?.watchChat) return;
    const unwatch = bridge.watchChat((chat) => saveChat(chat));
    let live = true;
    void bridge.run('chatList').then(({ value }) => {
      if (live && Array.isArray(value)) value.forEach((chat: Chat) => saveChat(chat, true));
    }).catch(() => {});
    return () => { live = false; unwatch(); };
  }, [bridge]);

  useEffect(() => {
    if (!bridge) return;
    const unwatch = bridge.watch(setReal);
    const unnav = bridge.navigate((next) => { if (routes.includes(next as Route)) navigate(next as Route); });
    const tick = setInterval(() => {
      void bridge.run('snapshot').then(({ value }) => { if (value) setReal(value as Snapshot); }).catch(() => {});
    }, 30000);
    void bridge.run('snapshot').then(({ value }) => { if (value) setReal(value as Snapshot); })
      .catch(() => setToast({ text: 'Local desktop service unavailable', error: true })).finally(() => setLoading(false));
    return () => { unwatch(); unnav(); clearInterval(tick); };
  }, [bridge]);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    void bridge.run('checkUpdate').then(({ value }) => {
      const result = value as { version?: string | null } | undefined;
      if (active && result?.version) setAvailableVersion(result.version);
    }).catch(() => {});
    return () => { active = false; };
  }, [bridge]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setQuery(''); setOverlay((value) => value?.type === 'command' ? null : { type: 'command' });
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme, language]);
  useEffect(() => {
    if (!toast || (toast.browserAction && usingAccount)) return;
    const id = setTimeout(() => setToast(null), 4600);
    return () => clearTimeout(id);
  }, [toast, usingAccount?.id]);

  const send: Send = async (action, data = {}) => {
    try {
      const { error, value, blockingClients } = await bridge!.run(action, data);
      const tr: Text = (en, pl) => languageRef.current === 'pl' ? pl : en;
      if (error) {
        if (action === 'sessionsCached') return false;
        const message = tr(...(errors[error] || ['The operation could not be completed.', 'Nie udało się ukończyć operacji.']));
        const processNames = { cli: 'Codex CLI', ide: 'VS Code', desktop: 'Codex Desktop' };
        const blockers = blockingClients?.map((key) => processNames[key]).join(', ');
        const browserAction = error === 'SHARED_BROWSER_REQUIRED' && (action === 'sharedLogin' || action === 'openProfileDesktop') ? action : undefined;
        showToast(blockers ? `${tr('Detected', 'Wykryto')} ${blockers}. ${message}` : message, true, browserAction);
        return false;
      }
      if (action === 'refresh') {
        const info = value as { updated: number; errors: number };
        const result = info.errors ? tr('Some usage data could not be refreshed.', 'Nie udało się odświeżyć części danych.')
          : info.updated ? tr('Usage updated.', 'Zaktualizowano limity.')
            : tr('No new usage data.', 'Brak nowych odczytów limitów.');
        setRefreshMessage(result);
      }
      if (action === 'redeemReset' && value) {
        const { outcome, refreshed } = value as { outcome: string; refreshed: boolean };
        const used = outcome === 'reset' || outcome === 'alreadyRedeemed';
        const message = used ? tr('Manual reset used.', 'Wykorzystano ręczny reset.')
          : outcome === 'nothingToReset' ? tr('Codex reports no limit window eligible for reset.', 'Codex nie zgłasza żadnego okna limitu kwalifikującego się do resetu.')
          : outcome === 'noCredit' ? tr('No manual resets are available.', 'Brak dostępnych ręcznych resetów.')
          : tr('Codex did not report a reset balance.', 'Codex nie podał liczby dostępnych resetów.');
        showToast(refreshed ? message : message + ' ' + tr('Could not refresh limits. Refresh to see the current balance.',
          'Nie udało się odczytać limitów. Odśwież dane, aby zobaczyć aktualną liczbę resetów.'), !refreshed || !used);
      }
      if (action === 'deleteSession' && value === true) showToast(tr('Local session deleted.', 'Usunięto lokalną sesję.'));
      if (action === 'copySession') showToast(tr('Session ID copied', 'Skopiowano identyfikator sesji'));
      if (action === 'copyLoginLink' && value === true) showToast(tr('Sign-in link copied.', 'Skopiowano link do logowania.'));
      if (action === 'copyDeviceLogin' && value === true) showToast(data.key === 'code'
        ? tr('Device code copied.', 'Skopiowano kod urządzenia.')
        : tr('Sign-in link copied.', 'Skopiowano link do logowania.'));
      if (action === 'deviceLogin' && value === true) showToast(tr('Account signed in.', 'Zalogowano konto.'));
      if (action === 'closeCodexClients' && value === true) {
        showToast(tr('Codex processes are closed. Choose an application to open with this account.', 'Procesy Codexa są zamknięte. Wybierz aplikację, którą chcesz otworzyć z tym kontem.'));
      }
      if (action === 'shareSession' && value === true) {
        showToast(data.key === 'ide' ? tr('Find the conversation in the Codex sidebar in VS Code.', 'Odszukaj rozmowę w panelu Codexa w VS Code.')
          : tr('Conversation opened on the selected account.', 'Otwarto rozmowę na wybranym koncie.'));
      }
      if (action === 'sharedLogin' && value === true) showToast(tr('Shared sign-in verified for the next launch.', 'Potwierdzono wspólne logowanie dla kolejnego uruchomienia.'));
      if ((action === 'importSkill' || action === 'importRepositorySkill') && typeof value === 'string') showToast(tr('Skill imported. Reopen the Codex session to use it.', 'Zaimportowano skill. Otwórz ponownie sesję Codexa, aby go użyć.'));
      return value;
    } catch {
      if (action === 'sessionsCached') return false;
      showToast(t('Local service unavailable.', 'Usługa lokalna niedostępna.'), true);
      return false;
    }
  };
  const add = () => setOverlay({ type: 'profile' });
  async function checkForUpdates() {
    setCheckingUpdate(true);
    try {
      const result = await send('checkUpdate') as { enabled: boolean; version?: string | null } | false;
      if (!result) return;
      setAvailableVersion(result.version ?? null);
      if (!result.enabled) showToast(t('Updates are available in the installed Windows app.', 'Aktualizacje są dostępne w zainstalowanej aplikacji Windows.'));
      else if (!result.version) showToast(t('You have the latest version.', 'Masz najnowszą wersję.'));
    } finally {
      setCheckingUpdate(false);
    }
  }
  async function testNotification() {
    setTestingNotification(true);
    try {
      const result = await send('testNotification');
      if (result === true) showToast(t('Windows accepted the test notification.', 'Windows przyjął powiadomienie testowe.'));
      if (result === false) showToast(t('Windows did not confirm the test notification.', 'Windows nie potwierdził wyświetlenia powiadomienia.'), true);
    } finally {
      setTestingNotification(false);
    }
  }
  const showLaunch = (id: string) => { setToast(null); setLaunchHistory('all'); setOverlay({ type: 'launch', id }); };
  const showSharedSession = (thread: string, source: string, preferred = selected) => {
    const target = shareTargets.find((p) => p.id === preferred) ?? shareTargets[0];
    if (!target) return;
    setToast(null);
    setOverlay({ type: 'shareSession', id: source, thread, target: target.id, client: 'cli' });
  };
  const selectAccount = async (id: string) => {
    if (selected !== id && !await send('select', { id })) return;
    setToast(null);
    setOverlay({ type: 'useAccount', id });
  };
  const closeOverlay = () => { setOverlay(null); setToast(null); };
  function showChat(chat: Chat) {
    saveChat(chat, true);
    setActiveChat(chat.id);
    navigate('Sessions');
  }
  function chooseChatAccount(preferred: string | null, session?: { source: string; thread: string }) {
    const target = chatTargets.find((p) => p.id === preferred) ?? chatTargets.find((p) => p.id === selected) ?? chatTargets[0];
    if (!target) return;
    setToast(null);
    setOverlay({ type: 'chatAccount', target: target.id, session });
  }
  async function openChat(id: string, session?: { source: string; thread: string }) {
    setToast(null);
    const result = session && session.source !== id
      ? await send('shareSession', { id: session.source, target: id, thread: session.thread, key: 'chat' })
      : await send('chatOpen', { id, thread: session?.thread });
    if (result) showChat(result as Chat);
  }
  async function launchFromDialog(id: string, thread?: string, standardHistory = false) {
    setToast(null);
    const launched = standardHistory ? await send('openLocalHistory') : await send('open', { key: 'cli', id, thread });
    if (launched === true) setOverlay((active) => active?.type === 'launch' && active.id === id ? null : active);
  }
  const resetControl = (id: string, reading: Profile | StandardReading) =>
    <ResetCredits reading={reading} t={t} disabled={!cli || !!busy} onRedeem={() => void send('redeemReset', { id })}/>;
  const actions = (p: Profile) => ({ p, selected: p.id === selected, t, language, send, cli, resetControl: resetControl(p.id, p),
    loginDisabled: !cli || p.running || (!!busy && !(login?.target === 'profile' && login.profile === p.id && ['browser', 'copied'].includes(login.stage))),
    loginBusy: !!busy,
    edit: () => setOverlay({ type: 'profile', profile: p }), remove: () => setOverlay({ type: 'remove', profile: p }),
    launch: () => showLaunch(p.id),
    select: () => void selectAccount(p.id),
    sessions: () => { setSessionProfile(p.id); navigate('Sessions'); } });
  const clientGrid = <div className="grid client-grid">{clients.map((client) =>
    <ClientCard key={client.key} client={client} selected={current} t={t} inspect={() => setOverlay({ type: 'diagnose', key: client.key })}
      open={() => { if (client.key === 'cli' && current) showLaunch(current.id); else void send('open', { key: client.key }); }}/>)}</div>;
  const addButton = <button className="btn primary" onClick={add}><Plus size={16}/>{t('Add account', 'Dodaj konto')}</button>;
  const refreshButton = <button className="btn" disabled={!!busy || !cli || snapshot.refreshingUsage} onClick={() => {
    setRefreshMessage('');
    void send('refresh');
  }}>
    <RefreshCw size={15} className={snapshot.refreshingUsage ? 'spin' : ''}/>
    {snapshot.refreshingUsage ? t('Refreshing…', 'Odświeżanie…') : t('Refresh', 'Odśwież')}</button>;
  const noProfiles = <Empty icon={UsersRound} title={t('No accounts added yet', 'Nie dodano jeszcze kont')}
    body={t('Add a profile to connect a ChatGPT account and track Codex usage.', 'Dodaj profil, aby połączyć konto ChatGPT i śledzić limity Codexa.')}>{addButton}</Empty>;
  const shown = profiles.filter((p) => matches(p, search) && (filter === 'all' || p.state === filter || p.auth === filter));
  if (sort === 'name') shown.sort((a, b) => a.name.localeCompare(b.name, language));
  if (sort === 'recent') shown.sort((a, b) => b.created - a.created);
  const description: Record<Route, string> = {
    Overview: t('Manage your Codex accounts, usage, and integrations.', 'Zarządzaj kontami, limitami i integracjami Codexa.'),
    Accounts: t('Organize profiles and manage their sign-ins.', 'Organizuj profile i zarządzaj logowaniem.'),
    Integrations: t('Check local clients and their supported capabilities.', 'Sprawdź lokalnych klientów i ich funkcje.'),
    Usage: t('Track account limits and upcoming resets.', 'Sprawdzaj limity kont i najbliższe resety.'),
    Skills: t('Install and browse skills for each Codex folder.', 'Instaluj i przeglądaj skille dostępne w poszczególnych katalogach Codexa.'),
    Sessions: t('Browse your history and open conversations across accounts.', 'Przeglądaj historię i otwieraj rozmowy na różnych kontach.'),
    Automation: t('Control monitoring and limit notifications.', 'Steruj monitorowaniem i powiadomieniami o limitach.'),
    Activity: t('Review local changes, diagnostics, and usage events.', 'Przejrzyj lokalne zmiany, diagnostykę i zdarzenia limitów.'),
    Security: t('Check the local runtime and credential storage requirements.', 'Sprawdź środowisko lokalne i wymagania magazynu poświadczeń.'),
    Settings: t('Set your desktop preferences.', 'Zmień preferencje aplikacji desktopowej.'),
  };
  const title = (name: Route) => t(name, routePl[routes.indexOf(name)]);
  const pageActions: Partial<Record<Route, React.ReactNode>> = {
    Overview: <>{refreshButton}{addButton}</>, Accounts: <>{refreshButton}{addButton}</>, Usage: refreshButton,
    Sessions: <button className="btn primary" disabled={!newSessionProfile || !cli || !!busy}
      onClick={() => { if (newSessionProfile) showLaunch(newSessionProfile.id); }}>
      <Plus size={16}/>{t('New session', 'Nowa sesja')}
    </button>,
    Settings: <button className="btn" disabled={!!busy || checkingUpdate} onClick={() => void checkForUpdates()}>
      <RefreshCw size={15} className={checkingUpdate ? 'spin' : ''}/>{t('Check for updates', 'Sprawdź aktualizacje')}
    </button>,
    Integrations: <button className="btn" disabled={!!busy} onClick={() => void send('scan')}><RefreshCw size={15}/>{t('Scan clients', 'Sprawdź klientów')}</button>,
    Activity: <button className="btn" onClick={() => void send('export')} disabled={!activity.length}><Download size={15}/>{t('Export', 'Eksportuj')}</button>,
    Security: <button className="btn primary" disabled={!!busy} onClick={() => void send('security')}><ShieldCheck size={16}/>{t('Run security check', 'Sprawdź bezpieczeństwo')}</button>,
  };
  const setting = (key: keyof Settings, value: string | number | boolean) => void send('settings', { key, value });
  function switchRow(key: keyof Settings, label: string, body: string, disabled = false) {
    return <label className="setting-row"><span><strong>{label}</strong><small>{body}</small></span>
      <input type="checkbox" role="switch" checked={!!settings[key]} onChange={(e) => key === 'monitoring' && !e.target.checked ? void send('pause') : setting(key, e.target.checked)} disabled={disabled}/>
    </label>;
  }
  function selectRow(key: keyof Settings, label: string, body: string, options: [string | number, string][]) {
    return <label className="setting-row"><span><strong>{label}</strong><small>{body}</small></span>
      <select aria-label={label} value={String(settings[key])} onChange={(e) => setting(key, typeof settings[key] === 'number' ? Number(e.target.value) : e.target.value)}>
        {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    </label>;
  }
  const liveEvents = activity.filter((event) => (activityType === 'all' || event.kind === activityType) &&
    t(...(eventNames[event.kind] || ['', ''])).toLowerCase().includes(activityQuery.toLowerCase()));
  if (activityOrder === 'old') liveEvents.reverse();

  return <div className="shell">
    <aside className={'sidebar' + (mobile ? ' mobile-open' : '')}>
      <button className="brand" onClick={() => navigate('Overview')}><Logo/><span>Codex Manager</span></button>
      <button className="search-button" onClick={() => { setQuery(''); setOverlay({ type: 'command' }); }}><Search size={15}/><span>{t('Search anything…', 'Szukaj…')}</span><kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'} K</kbd></button>
      <nav aria-label={t('Main navigation', 'Nawigacja główna')}>
        {([['Overview', 'Accounts', 'Usage', 'Sessions', 'Skills'], ['Integrations', 'Automation', 'Activity', 'Security', 'Settings']] as Route[][]).map((group) =>
          <div className="nav-group" key={group[0]}>{group.map((name) => {
            const Icon = navIcons[routes.indexOf(name)];
            return <button key={name} onClick={() => navigate(name)} className={route === name ? 'active' : ''} aria-current={route === name ? 'page' : undefined}>
              <Icon size={17}/>{title(name)}</button>;
          })}</div>)}
      </nav>
      <div className="sidebar-bottom">
        <div className="app-status"><div><span><i className="green-dot"/>{t('Local workspace', 'Środowisko lokalne')}</span><small>v{version} · {clients.filter((c) => c.detected).length} {t('clients', 'klientów')}</small></div>
          <div className="app-status-actions"><button className={'icon-btn update-check' + (availableVersion ? ' update-ready' : '')}
            title={availableVersion ? t(`Install CodexSwap ${availableVersion}`, `Zainstaluj CodexSwap ${availableVersion}`) : t('Check for updates', 'Sprawdź aktualizacje')}
            aria-label={availableVersion ? t(`Install CodexSwap ${availableVersion}`, `Zainstaluj CodexSwap ${availableVersion}`) : t('Check for updates', 'Sprawdź aktualizacje')}
            disabled={!!busy || checkingUpdate}
            onClick={() => availableVersion ? void send('installUpdate') : void checkForUpdates()}>
            {availableVersion ? <Download size={16}/> : <RefreshCw size={16} className={checkingUpdate ? 'spin' : ''}/>}</button>
            <button className="icon-btn" title={t('Toggle theme', 'Przełącz motyw')} aria-label={t('Toggle theme', 'Przełącz motyw')} onClick={() => setting('theme', settings.theme === 'light' ? 'dark' : 'light')}>
              {settings.theme === 'light' ? <Moon size={16}/> : <Sun size={16}/>}</button></div></div>
      </div>
    </aside>
    <div className="workspace">
      <header className="topbar"><div><button className="icon-btn hamburger" onClick={() => setMobile((value) => !value)} aria-expanded={mobile} aria-label={t('Menu', 'Menu')}><Menu size={19}/></button>
        <span className="mobile-brand">Codex Manager</span></div>
      </header>
      <main id="content">
        {availableVersion && <div className="notice update-notice">
          <span role="status">{busy === 'installUpdate'
            ? t('Preparing the update…', 'Przygotowywanie aktualizacji…')
            : t(`CodexSwap ${availableVersion} is available.`, `Dostępna jest wersja CodexSwap ${availableVersion}.`)}</span>
          <div className="button-row">
            <button className="btn" disabled={busy === 'installUpdate'} onClick={() => setAvailableVersion(null)}>{t('Later', 'Później')}</button>
            <button className="btn primary" disabled={!!busy} onClick={() => void send('installUpdate')}>
              <Download size={15}/>{t('Install update', 'Zainstaluj aktualizację')}
            </button>
          </div>
        </div>}
        <div className="page-head"><div><h1>{title(route)}</h1><p>{description[route]}</p></div><div className="button-row">{pageActions[route]}</div></div>
        {login?.device ? <section className="notice login-notice device-login">
          <div role="status">
            <strong>{t('Sign in on another computer', 'Logowanie na innym komputerze')}</strong>
            <p>{t('Open this address on the other computer, sign in and enter the one-time code. Keep CodexSwap open.',
              'Otwórz ten adres na drugim komputerze, zaloguj się i wpisz jednorazowy kod. Pozostaw CodexSwap otwarty.')}</p>
          </div>
          <div className="device-login-fields">
            <code>{login.device.url}</code>
            <button className="btn" onClick={() => void send('copyDeviceLogin', { id: login.profile, key: 'url' })}>
              <Copy size={13}/>{t('Copy address', 'Kopiuj adres')}
            </button>
            <code className="device-code">{login.device.code}</code>
            <button className="btn" onClick={() => void send('copyDeviceLogin', { id: login.profile, key: 'code' })}>
              <Copy size={13}/>{t('Copy code', 'Kopiuj kod')}
            </button>
          </div>
          <button className="btn" onClick={() => void send('cancelLogin')}>{t('Cancel', 'Anuluj')}</button>
        </section> : login && <div className="notice login-notice" role="status"><RefreshCw className="spin" size={16}/><span>{login.stage === 'copied'
          ? t('Sign-in link copied. Open it in a browser on this computer.', 'Skopiowano link. Otwórz go w przeglądarce na tym komputerze.')
          : login.stage === 'browser'
          ? login.target === 'shared' ? t('Choose the indicated account in your browser to update shared Codex sign-in.', 'Wybierz wskazane konto w przeglądarce, aby zmienić wspólne logowanie Codexa.')
            : t('Complete sign-in in your browser.', 'Zakończ logowanie w przeglądarce.')
          : login.stage === 'verifying' ? t('Verifying the account…', 'Sprawdzanie konta…')
          : t('Starting OpenAI sign-in…', 'Uruchamianie logowania OpenAI…')}</span>{login.stage !== 'verifying' &&
          <button className="btn" onClick={() => void send('cancelLogin')}>{t('Cancel', 'Anuluj')}</button>}</div>}
        {loading ? <div className="grid stat-grid" aria-label={t('Loading', 'Ładowanie')} aria-busy="true">{[0, 1, 2, 3].map((n) => <div className="panel skeleton" key={n}/>)}</div>
          : <>
          {['Overview', 'Accounts', 'Usage'].includes(route) && refreshMessage && !snapshot.refreshingUsage &&
            <p className="refresh-status muted" role="status">{refreshMessage}</p>}
          {route === 'Usage' && <UsageDashboard profiles={profiles} t={t} language={language}
            onLaunch={cli && !busy ? showLaunch : undefined}/>}
          {cli && route === 'Usage' && <div className="panel usage-panel">
            <Section title={t('Standard Codex CLI', 'Zwykły Codex CLI')}/>
            {standard ? <div className="usage-row">
              <div><strong>{standard.email || t('ChatGPT account', 'Konto ChatGPT')} · {standard.plan}</strong>
                <p>{t('Manager profile', 'Profil w Managerze')} · {profiles.find((p) => p.id === standard.profileId)?.name ?? t('No matching login', 'Brak zgodnego logowania')}</p>
                <small>ChatGPT workspace · {standard.workspaceId}</small></div>
              <div>{standard.windows.map((w) => <WindowBar key={w.key} window={w} stale={standard.state === 'stale'} t={t} language={language}/>)}
                {!standard.windows.length && <small>{t('No window percentages reported', 'Brak odczytu procentowego')}</small>}
                <QuotaNotice reading={standard} t={t}/></div>
              <div><strong>{t(...stateText[standard.state])}</strong><p>{formatDate(standard.updated || null, language)}</p>
                {resetControl('standard', standard)}</div>
            </div> : <p className="quiet">{snapshot.standardUsage?.status === 'error' ? t(...(errors[snapshot.standardUsage.error] ?? errors.USAGE_UNAVAILABLE))
              : snapshot.standardUsage?.status === 'signedOut' ? t('No ChatGPT login in the standard CLI.', 'Brak logowania ChatGPT w zwykłym CLI.')
              : t('Choose Refresh to read the login used by the codex command.', 'Kliknij Odśwież, aby odczytać limity konta używanego przez polecenie codex.')}</p>}
          </div>}
          {route === 'Overview' && <>
            <div className="grid stat-grid">
              {[
                [UsersRound, t('Total accounts', 'Wszystkie konta'), profiles.length, signedCount + ' ' + t('signed in', 'zalogowanych'), 'indigo'],
                [UserRoundCheck, t('Available accounts', 'Dostępne konta'), availableCount, t('With confirmed capacity', 'Z potwierdzonym limitem'), 'green'],
                [CircleAlert, t('Limit reached', 'Osiągnięty limit'), limitCount, t('At subscription limit', 'Na granicy limitu'), 'amber'],
                [Clock3, t('Next known reset', 'Najbliższy reset'), nextReset(profiles) ? relative(nextReset(profiles), language) : '—', t('Across monitored profiles', 'W monitorowanych profilach'), 'sky'],
              ].map(([Icon, label, value, caption, tone]) => {
                const Glyph = Icon as typeof UsersRound;
                return <article className="panel stat" key={String(label)}><div><span>{String(label)}</span><span className={'stat-icon ' + tone}><Glyph size={16}/></span></div>
                  <strong>{String(value)}</strong><small>{String(caption)}</small></article>;
              })}
            </div>
            <div className="sync-line"><Badge tone={settings.monitoring ? 'green' : 'neutral'}>{settings.monitoring ? t('Monitoring enabled', 'Monitorowanie aktywne') : t('Monitoring paused', 'Monitorowanie wstrzymane')}</Badge>
              <span><Clock3 size={13}/>{t('Last sync', 'Ostatnia synchronizacja')} · {relative(lastSync, language)}</span>
              {activeCli.length > 0 && <span className="active-profiles"><Terminal size={13}/>{activeCli.map((p) => p.name).join(', ')}</span>}</div>
            <Section title={t('Accounts', 'Konta')}
              action={<button className="text-btn" onClick={() => navigate('Accounts')}>{t('Manage accounts', 'Zarządzaj kontami')}<ArrowRight size={14}/></button>}/>
            {profiles.length ? <div className="grid profile-grid">{profiles.map((p) => <ProfileCard key={p.id} {...actions(p)}/>)}</div> : noProfiles}
            <Section title={t('Client integrations', 'Integracje klientów')} action={<button className="text-btn" onClick={() => navigate('Integrations')}>{t('View integrations', 'Zobacz integracje')}<ArrowRight size={14}/></button>}/>
            {clientGrid}
            <Section title={t('Recent activity', 'Ostatnia aktywność')} action={<button className="text-btn" onClick={() => navigate('Activity')}>{t('View activity', 'Zobacz historię')}<ArrowRight size={14}/></button>}/>
            {activity.length ? <Events events={activity.slice(0, 4)} t={t} language={language}/> : <p className="quiet">{t('No activity recorded.', 'Brak zapisanych zdarzeń.')}</p>}
          </>}
          {route === 'Accounts' && <>
            <div className="toolbar"><label className="field-search"><Search size={16}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search profiles…', 'Szukaj profili…')}/></label>
              <label className="select-wrap"><ListFilter size={15}/><select aria-label={t('Filter accounts', 'Filtruj konta')} value={filter} onChange={(e) => setFilter(e.target.value)}>
                <option value="all">{t('All statuses', 'Wszystkie stany')}</option>{Object.entries(stateText).map(([key, label]) => <option key={key} value={key}>{t(...label)}</option>)}</select></label>
              <label className="select-wrap"><ArrowDownUp size={14}/><select aria-label={t('Sort accounts', 'Sortuj konta')} value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="manual">{t('Custom order', 'Kolejność własna')}</option><option value="name">{t('Name', 'Nazwa')}</option><option value="recent">{t('Newest', 'Najnowsze')}</option></select></label>
              <div className="segmented"><button aria-pressed={!table} onClick={() => setTable(false)} aria-label={t('Cards', 'Karty')}><LayoutGrid size={16}/></button>
                <button aria-pressed={table} onClick={() => setTable(true)} aria-label={t('Table', 'Tabela')}><List size={17}/></button></div>
            </div>
            {!profiles.length ? noProfiles : !shown.length ? <Empty icon={Search} title={t('No matching profiles', 'Brak pasujących profili')} body={t('Try a different search or filter.', 'Zmień wyszukiwanie lub filtr.')}/>
              : table ? <div className="panel table-wrap"><table><thead><tr><th>{t('Profile', 'Profil')}</th><th>{t('Authentication', 'Uwierzytelnienie')}</th><th>{t('Limit', 'Limit')}</th><th>{t('Manual resets', 'Ręczne resety')}</th><th>{t('Updated', 'Aktualizacja')}</th><th/></tr></thead><tbody>
                {shown.map((p) => <tr key={p.id}><td><div className="table-profile"><Avatar profile={p}/><button className="text-btn" onClick={actions(p).edit}>{p.name}</button></div></td>
                  <td>{t(...stateText[p.auth])}</td><td>{t(...stateText[p.state])}</td><td>{resetControl(p.id, p)}</td><td>{relative(p.updated, language)}</td>
                  <td><div className="account-table-actions">{p.auth === 'signedIn' && <button className="btn" onClick={() => void selectAccount(p.id)}>{t('Use account', 'Użyj konta')}</button>}<ProfileMenu {...actions(p)}/></div></td></tr>)}</tbody></table></div>
                : <div className="grid profile-grid">{shown.map((p) => <ProfileCard key={p.id} {...actions(p)} reorder={sort === 'manual' && !search && filter === 'all'}/>)}</div>}
          </>}
          {route === 'Integrations' && <>
            {clientGrid}
            <Section title={t('Capabilities', 'Możliwości')} caption={t('Last scan', 'Ostatnie skanowanie') + ' · ' + formatDate(lastScan, language)}/>
            <div className="panel table-wrap"><table><thead><tr><th>{t('Capability', 'Funkcja')}</th>{clients.map((c) => <th key={c.key}>{clientNames[c.key]}</th>)}</tr></thead>
              <tbody>{[t('Managed sign-in', 'Zarządzane logowanie'), t('Usage windows', 'Dane limitów'), t('Session resume', 'Wznawianie sesji')].map((label) => <tr key={label}><td>{label}</td>
                {clients.map((c) => <td key={c.key}>{c.supported ? <Badge tone="green">{t('Supported', 'Obsługiwane')}</Badge> : <span className="muted">{t('Unavailable', 'Niedostępne')}</span>}</td>)}</tr>)}</tbody></table></div>
          </>}
          {route === 'Usage' && <>
            {!!snapshot.sessionUsage?.length && <div className="panel usage-panel">
              <Section title={t('High usage recorded in local sessions', 'Wysokie zużycie odnotowane w sesjach')} caption={t('Session readings of 80% or more with a reset still ahead', 'Pomiary od 80% zużycia, których czas resetu jeszcze nie minął')}/>
              {snapshot.sessionUsage.map((w) => <div className="usage-row" key={[w.session, w.scope, w.minutes, w.reset].join('/')}>
                <div><strong title={w.session}>{t('Session', 'Sesja')} · {w.session.slice(-8)}</strong>
                  <p title={w.workspace ?? ''}>{t('Workspace at creation', 'Workspace przy utworzeniu')} · {w.workspace?.slice(0, 8) ?? '—'}</p></div>
                <div><strong>{t(w.used + '% used', 'Wykorzystano ' + w.used + '%')}</strong><p>{w.scope} · {w.minutes % 60 === 0 ? w.minutes / 60 + ' h' : w.minutes + ' min'}</p></div>
                <div><strong>{t('Reset', 'Reset')} · {formatDate(w.reset, language)}</strong><p>{t('Recorded', 'Pomiar')} · {formatDate(w.at, language)}</p></div>
              </div>)}
            </div>}
            <div className="panel usage-panel"><Section title={t('Usage by account', 'Wykorzystanie według konta')} caption={t('Source · Codex App Server', 'Źródło · Codex App Server')}/>
              {profiles.length ? profiles.map((p) => <div className="usage-row" key={p.id}><div className="table-profile"><Avatar profile={p}/><span className="usage-profile"><strong>{p.name}</strong>{p.email && <small>{p.email}</small>}<small>{t(...stateText[p.state])}</small></span></div>
                <div><QuotaNotice reading={p} t={t}/>{p.windows.length ? p.windows.map((w) => <WindowBar key={w.key} window={w} stale={p.state === 'stale'} t={t} language={language}/>) : <p className="muted">{t('No current usage data', 'Brak bieżących danych o limitach')}</p>}
                  {resetControl(p.id, p)}</div>
                <div className="usage-reset"><Clock3 size={15}/><span>{t('Next reset', 'Najbliższy reset')}<strong>{formatDate(nextReset([p]), language)}</strong>
                  <small>{p.error ? t(...(errors[p.error] ?? errors.USAGE_UNAVAILABLE)) : t('Updated', 'Aktualizacja') + ' ' + relative(p.updated, language)}</small>
                  {p.auth === 'signedIn' && <button className="text-btn" disabled={!cli || !!busy} onClick={() => showLaunch(p.id)}><Terminal size={14}/>{t('Open new CLI session', 'Otwórz nową sesję CLI')}</button>}</span></div></div>)
                : <div className="quiet"><CircleAlert size={16}/>{t('Add a CLI profile and sign in to see account usage.', 'Dodaj profil CLI i zaloguj się, aby sprawdzić limity.')}</div>}
            </div>
          </>}
          {route === 'Skills' && <Skills profiles={profiles} standardUsage={standard} t={t} language={language} send={send}/>}
          <div hidden={route !== 'Sessions'}>
            <ChatWorkspace chats={chats} active={activeChat} select={(id) => {
              if (!id) setSessionRevision((revision) => revision + 1);
              setActiveChat(id);
            }} remove={(id) => {
              setChats((current) => current.filter((chat) => chat.id !== id));
              setActiveChat((current) => current === id ? null : current);
              setSessionRevision((revision) => revision + 1);
            }} update={saveChat} send={send} t={t}/>
          </div>
          {route === 'Sessions' && !activeChat && <Sessions key={sessionRevision} profiles={profiles} profileId={profileLabel}
            chooseProfile={setSessionProfile} cli={cli} busy={!!busy} send={send} t={t} language={language}
            onChat={availableSessionClients.chat && chatTargets.length ? (thread, source) => chooseChatAccount(source, { source, thread }) : undefined}
            onShare={shareTargets.length ? showSharedSession : undefined}/>}
          {route === 'Automation' && <>
            <div className="panel settings-panel"><Section title={t('Profile assignment', 'Przypisanie profilu')}/>
              {selectRow('mode', t('Profile mode', 'Tryb profili'), t('Choose how to set the default for new managed CLI sessions.', 'Wybierz, jak ustawić profil domyślny nowych sesji CLI.'), [
                ['global', t('Global selection', 'Wybór globalny')], ['independent', t('Independent CLI profile', 'Niezależny profil CLI')],
              ])}
              {settings.mode === 'independent' && <label className="setting-row"><span><strong>{t('Default CLI profile', 'Domyślny profil CLI')}</strong>
                <small>{t('Applies to new CLI sessions opened from Integrations.', 'Dotyczy nowych sesji CLI otwieranych z ekranu Integracje.')}</small></span>
                <select aria-label={t('Default CLI profile', 'Domyślny profil CLI')} value={cliProfile ?? ''} onChange={(e) => void send('assignCli', { id: e.target.value })}>
                  <option value="">{t('Unassigned', 'Nieprzypisany')}</option>
                  {profiles.filter((p) => p.auth === 'signedIn').map((p) => <option value={p.id} key={p.id}>{accountOption(p.name, p, t, language)}</option>)}</select></label>}
            </div>
            <div className="panel settings-panel"><Section title={t('Usage monitoring', 'Monitorowanie limitów')}/>
              {switchRow('monitoring', t('Automatic refresh', 'Automatyczne odświeżanie'), t('Periodically check managed CLI profiles.', 'Okresowo sprawdzaj zarządzane profile CLI.'))}
              {selectRow('frequency', t('Refresh frequency', 'Częstotliwość odświeżania'), t('Requests slow down after errors.', 'Żądania zwalniają po błędach.'), [[60,'1 min'], [300,'5 min'], [900,'15 min'], [1800,'30 min'], [3600,'60 min']])}
            </div>
            <div className="panel settings-panel"><Section title={t('Notifications', 'Powiadomienia')}
              action={<button className="btn" disabled={testingNotification} onClick={() => void testNotification()}>
                <Bell size={15}/>{testingNotification ? t('Testing…', 'Testowanie…') : t('Test notification', 'Testuj powiadomienie')}
              </button>}/>
              {switchRow('noticeNear', t('Approaching a limit', 'Zbliżanie do limitu'), t('Show a notification at 80% usage.', 'Powiadom przy 80% użycia.'))}
              {switchRow('noticeReached', t('Limit reached', 'Osiągnięty limit'), t('Show a notification for confirmed exhaustion.', 'Powiadom po potwierdzonym wyczerpaniu limitu.'))}
              {switchRow('noticeReset', t('Capacity restored', 'Odnowiony limit'), t('Notify when usage returns below the warning level.', 'Powiadom po powrocie poniżej progu ostrzeżenia.'))}
              {switchRow('noticeAuth', t('Sign-in required', 'Wymagane logowanie'), t('Notify when a previously confirmed account is signed out.', 'Powiadom o wylogowaniu wcześniej potwierdzonego konta.'))}
            </div>
            <div className="notice"><ShieldCheck size={18}/><span>{t('Account changes are manual. Managed CLI windows keep the profile they started with.', 'Konto zmienia się ręcznie. Zarządzane konsole CLI zachowują profil wybrany przy uruchomieniu.')}</span></div>
          </>}
          {route === 'Activity' && <>
            <div className="toolbar"><label className="field-search"><Search size={15}/><input placeholder={t('Search activity…', 'Szukaj zdarzeń…')} value={activityQuery} onChange={(e) => setActivityQuery(e.target.value)}/></label>
              <label className="select-wrap"><ListFilter size={15}/><select aria-label={t('Event type', 'Typ zdarzenia')} value={activityType} onChange={(e) => setActivityType(e.target.value)}>
                <option value="all">{t('All events', 'Wszystkie zdarzenia')}</option>{[...new Set(activity.map((event) => event.kind))].map((kind) => <option key={kind} value={kind}>{t(...(eventNames[kind] || ['Local event','Zdarzenie lokalne']))}</option>)}</select></label>
              <label className="select-wrap"><ArrowDownUp size={15}/><select aria-label={t('Order', 'Kolejność')} value={activityOrder} onChange={(e) => setActivityOrder(e.target.value)}><option value="new">{t('Newest first', 'Najnowsze najpierw')}</option><option value="old">{t('Oldest first', 'Najstarsze najpierw')}</option></select></label>
              <button className="btn danger-text" disabled={!activity.length} onClick={() => setOverlay({ type: 'clear' })}>{t('Clear history', 'Wyczyść historię')}</button></div>
            {liveEvents.length ? <Events events={liveEvents} t={t} language={language}/> : <Empty icon={Activity} title={t('No matching events', 'Brak pasujących zdarzeń')} body={t('Local activity will appear here.', 'Tutaj pojawią się lokalne zdarzenia.')}/>}
          </>}
          {route === 'Security' && <>
            <div className="panel settings-panel"><Section title={t('Runtime checks', 'Kontrole środowiska')} caption={security ? formatDate(security.at, language) : t('Run a check to verify the current desktop runtime.', 'Uruchom kontrolę, aby sprawdzić środowisko desktopowe.')}/>
              {([
                ['renderer', t('Renderer isolation', 'Izolacja interfejsu'), t('Sandbox, context isolation and disabled Node integration.', 'Sandbox, izolacja kontekstu i wyłączona integracja Node.')],
                ['localOrigin', t('Local application origin', 'Lokalne źródło aplikacji'), t('The main window is loaded from the internal application origin.', 'Główne okno ładuje się z wewnętrznego źródła aplikacji.')],
                ['profilePaths', t('Profile directory', 'Katalog profili'), t('The managed directory resolves to its expected local path.', 'Zarządzany katalog wskazuje oczekiwaną ścieżkę lokalną.')],
                ['permissions', t('Profile directory access', 'Dostęp do katalogu profili'), t('Check Windows ACL entries for broad write permissions.', 'Sprawdź reguły zapisu dla szerokich grup użytkowników Windows.')],
                ['credentialSystem', t('System encryption availability', 'Dostępność szyfrowania systemowego'), t('Electron reports OS encryption availability. Codex validates its own keyring on login.', 'Electron zgłasza dostępność szyfrowania systemowego. Codex sprawdza swój magazyn podczas logowania.')],
              ] as const).map(([key, label, detail]) => <div className="setting-row" key={key}><span><strong>{label}</strong><small>{detail}</small></span>
                <Badge tone={security?.[key] ? 'green' : security?.[key] === false ? 'amber' : 'neutral'}>{security ? security[key] === true ? t('Passed', 'Zaliczono') : security[key] === false
                  ? t('Check required', 'Wymaga kontroli') : t('Unavailable', 'Niedostępne') : t('Pending', 'Oczekuje')}</Badge></div>)}
            </div>
            <div className="panel settings-panel"><Section title={t('Network and credentials', 'Sieć i poświadczenia')}/>
              <div className="setting-row"><span><strong>{t('OpenAI sign-in', 'Logowanie OpenAI')}</strong><small>auth.openai.com · chatgpt.com</small></span><LockKeyhole size={18}/></div>
              <div className="setting-row"><span><strong>{t('Credential ownership', 'Właściciel poświadczeń')}</strong><small>{t('Official Codex CLI uses its system keyring backend.', 'Oficjalny Codex CLI korzysta z systemowego magazynu poświadczeń.')}</small></span><ShieldCheck size={18}/></div>
            </div>
          </>}
          {route === 'Settings' && <>
            <div className="panel settings-panel"><Section title={t('Appearance and language', 'Wygląd i język')}/>
              {selectRow('theme', t('Theme', 'Motyw'), t('Set the color scheme.', 'Wybierz schemat kolorów.'), [['dark', t('Dark', 'Ciemny')], ['light', t('Light', 'Jasny')], ['system', t('System', 'Systemowy')]])}
              {selectRow('language', t('Language', 'Język'), t('Change the interface language.', 'Zmień język interfejsu.'), [['en','English'], ['pl','Polski']])}</div>
            <div className="panel settings-panel"><Section title={t('Background activity', 'Praca w tle')}/>
              {switchRow('tray', t('System tray', 'Zasobnik systemowy'), t('Show a Codex Manager icon in the system tray.', 'Pokaż ikonę Codex Manager w zasobniku.'))}
              {switchRow('minimize', t('Hide to tray', 'Ukryj w zasobniku'), t('Keep the app open after minimizing or closing the window.', 'Utrzymuj aplikację po minimalizacji lub zamknięciu okna.'), !settings.tray)}
              {switchRow('startup', t('Start at login', 'Uruchom po zalogowaniu'), t('Launch the installed app when you sign in to Windows.', 'Uruchom zainstalowaną aplikację po zalogowaniu do Windows.'))}
            </div>
            <div className="panel settings-panel"><Section title={t('Privacy', 'Prywatność')}/>
              {selectRow('retention', t('Keep event history for', 'Przechowuj historię zdarzeń przez'),
                t('Older events are removed automatically. Local changes to settings and profiles expire after 10 minutes.',
                  'Starsze zdarzenia są usuwane automatycznie. Lokalne zmiany ustawień i profili wygasają po 10 minutach.'),
                Array.from({ length: 7 }, (_, index) => [index + 1, index === 0 ? t('1 day', '1 dzień') : (index + 1) + t(' days', ' dni')]))}</div>
            <div className="panel settings-panel"><Section title={t('About', 'O aplikacji')}/><div className="setting-row"><strong>Codex Manager</strong><span className="muted">v{version} · Windows</span></div></div>
          </>}
          </>}
      </main>
    </div>
    {usingAccount && !login && <Modal title={t('Use selected account', 'Użyj wybranego konta')} close={closeOverlay} wide>
      <div className="launch-profile"><Avatar profile={usingAccount}/><div className="truncate"><strong>{usingAccount.name}</strong><small>{usingAccount.email}</small></div></div>
      <div className="account-targets">
        {availableSessionClients.chat && <button className="btn" disabled={!!busy || !chatTargets.length} onClick={() => chooseChatAccount(usingAccount.id)}>
          <MessageSquare size={16}/>{t('Start a chat', 'Rozpocznij czat')}</button>}
        <button className="btn" disabled={!cli || !!busy} onClick={() => showLaunch(usingAccount.id)}><Terminal size={16}/>{t('Open Codex CLI', 'Otwórz Codex CLI')}</button>
        <button className="btn" disabled={!cli || !!busy || !clients.some((client) => client.key === 'ide' && !!client.extension)}
          onClick={async () => { setToast(null); if (await send('openProfileIde', { id: usingAccount.id }) === true) closeOverlay(); }}><CodeXml size={16}/>{t('Open VS Code with this account', 'Otwórz VS Code z tym kontem')}</button>
        <button className="btn" disabled={!cli || !!busy || !clients.some((client) => client.key === 'desktop' && client.detected)}
          onClick={async () => { setToast(null); if (await send('openProfileDesktop', { id: usingAccount.id }) === true) closeOverlay(); }}><Monitor size={16}/>{t('Open Codex Desktop', 'Otwórz Codex Desktop')}</button>
      </div>
      <p>{t('CLI and freshly started VS Code use the saved profile. Codex Desktop uses the Windows shared sign-in.',
        'CLI i ponownie uruchomione VS Code korzystają z zapisanego profilu. Codex Desktop używa wspólnego logowania Windows.')}</p>
      <div className="picker-footer">
        <button className="btn danger" disabled={!!busy} onClick={() => { setToast(null); void send('closeCodexClients'); }}>
          {t('Close all Codex processes', 'Zamknij wszystkie procesy Codexa')}
        </button>
        <small>{t('Closes Codex CLI, Desktop and background processes. VS Code may ask you to save files.', 'Zamyka Codex CLI, Desktop i procesy w tle. VS Code może poprosić o zapis plików.')}</small>
      </div>
      <div className="picker-footer">
        <button className="btn primary" disabled={!cli || !!busy}
          onClick={async () => { setToast(null); if (await send('sharedLogin', { id: usingAccount.id }) === true) setOverlay(null); }}>{t('Update shared sign-in', 'Zaktualizuj wspólne logowanie')}</button>
        <small>{t('For the next launch of clients using that same Codex folder. Close those clients before applying.', 'Dla kolejnego uruchomienia klientów używających tego samego katalogu Codexa. Przed aktualizacją zamknij te klienty.')}</small>
      </div>
      {toast && <p className={toast.error ? 'picker-error' : undefined} role={toast.error ? 'alert' : 'status'}>{toast.text}</p>}
      {toast?.browserAction && <button className="btn" disabled={!!busy}
        onClick={async () => {
          const action = toast.browserAction!;
          if (await send(action, { id: usingAccount.id, value: true }) === true) setOverlay(null);
        }}>{t('Authorize shared sign-in in browser', 'Autoryzuj wspólne logowanie w przeglądarce')}</button>}
    </Modal>}
    {chatAccount && <Modal title={chatAccount.session ? t('Open in chat', 'Otwórz w czacie') : t('Start a chat', 'Rozpocznij czat')}
      close={() => { if (!busy) closeOverlay(); }}>
      <label className="form-field">{t('Account for this chat', 'Konto dla tego czatu')}
        <select value={chatAccount.target} disabled={!!busy}
          onChange={(event) => setOverlay({ ...chatAccount, target: event.target.value })}>
          {shareTargets.map((p) => <option key={p.id} value={p.id} disabled={p.running}>{accountOption(p.name, p, t, language)}{p.email && ' · ' + p.email}</option>)}
        </select>
      </label>
      {chatAccount.session && chatAccount.session.source !== chatAccount.target && <p>
        {t('A linked copy of the text messages will be opened on this account.', 'Na tym koncie otworzy się powiązana kopia wiadomości tekstowych.')}
      </p>}
      {toast?.error && <p className="picker-error" role="alert">{toast.text}</p>}
      <div className="modal-actions">
        <button className="btn" disabled={!!busy} onClick={closeOverlay}>{t('Cancel', 'Anuluj')}</button>
        <button className="btn primary" disabled={!!busy || !chatTargets.some((p) => p.id === chatAccount.target)}
          onClick={() => void openChat(chatAccount.target, chatAccount.session)}>
          {chatAccount.session ? t('Open chat', 'Otwórz czat') : t('Choose project folder', 'Wybierz folder projektu')}
        </button>
      </div>
    </Modal>}
    {sharingSession && <Modal title={t('Open shared conversation', 'Otwórz wspólną rozmowę')} close={() => { if (!busy) closeOverlay(); }}>
      <p>{t('When the destination uses a different history, Manager saves a linked copy of the text messages there.',
        'Jeśli miejsce docelowe ma osobną historię, Manager zapisze w niej powiązaną kopię wiadomości tekstowych.')}</p>
      <label className="form-field">{t('Target account', 'Konto docelowe')}
        <select aria-label={t('Target account', 'Konto docelowe')} value={sharingSession.target} disabled={!!busy}
          onChange={(event) => setOverlay({ ...sharingSession, target: event.target.value })}>
          {shareTargets.map((p) => <option key={p.id} value={p.id}>{accountOption(p.name, p, t, language)}{p.email && ' · ' + p.email}</option>)}
        </select>
      </label>
      <label className="form-field">{t('Open in', 'Otwórz w')}
        <select aria-label={t('Open in', 'Otwórz w')} value={sharingSession.client} disabled={!!busy}
          onChange={(event) => setOverlay({ ...sharingSession, client: event.target.value as ClientKey | 'chat' })}>
          {(['chat', 'cli', 'ide', 'desktop'] as const).map((client) => <option key={client} value={client} disabled={!availableSessionClients[client]}>
            {client === 'chat' ? t('Chat in CodexSwap', 'Czat w CodexSwap') : client === 'ide' ? 'VS Code' : clientNames[client]}
          </option>)}
        </select>
      </label>
      {sharingSession.client === 'desktop' && <p>{t('Codex Desktop uses the account currently authorized for shared sign-in.', 'Codex Desktop korzysta z konta autoryzowanego we wspólnym logowaniu.')}</p>}
      {toast?.error && <p className="picker-error" role="alert">{toast.text}</p>}
      <div className="modal-actions">
        <button className="btn" disabled={!!busy} onClick={closeOverlay}>{t('Cancel', 'Anuluj')}</button>
        <button className="btn primary" disabled={!!busy || !availableSessionClients[sharingSession.client] || !shareTargets.some((p) => p.id === sharingSession.target)}
          onClick={async () => {
            setToast(null);
            const { id, thread, target, client } = sharingSession;
            const result = await send('shareSession', { id, thread, target, key: client });
            if (result) {
              setSessionRevision((revision) => revision + 1);
              if (client === 'chat') showChat(result as Chat);
              else setOverlay(null);
            }
          }}>{t('Open conversation', 'Otwórz rozmowę')}</button>
      </div>
    </Modal>}
    {launchingProfile && <Modal title={t('Open a session', 'Otwórz sesję')} close={closeOverlay} wide>
      <div className="launch-profile"><Avatar profile={launchingProfile}/><div className="truncate">
        <strong>{launchingProfile.name}</strong><small>{[launchingProfile.email, launchingProfile.plan].filter(Boolean).join(' · ')}</small>
      </div></div>
      <div className="button-row chat-launch-options">
        {availableSessionClients.chat && <button className="btn primary fresh-session" disabled={!!busy || !chatTargets.length}
          onClick={() => chooseChatAccount(launchingProfile.id)}><MessageSquare size={17}/>{t('Start a chat', 'Rozpocznij czat')}</button>}
        <button className={'btn fresh-session' + (availableSessionClients.chat ? '' : ' primary')} disabled={!!busy} onClick={() => void launchFromDialog(launchingProfile.id)}>
          <Plus size={17}/>{t('Start a new CLI session', 'Rozpocznij nową sesję CLI')}
        </button>
      </div>
      <h3 className="picker-heading">{t('Resume a saved session', 'Wznów zapisaną sesję')}</h3>
      <Sessions key={launchingProfile.id} profiles={profiles} profileId={profiles.some((p) => p.id === launchHistory) ? launchHistory : 'all'} chooseProfile={setLaunchHistory} cli={cli}
        busy={!!busy} send={send} t={t} language={language}
        onChat={availableSessionClients.chat && chatTargets.length ? (thread, source) => chooseChatAccount(launchingProfile.id, { source, thread }) : undefined}
        onResume={(thread, source) => {
          if (source === launchingProfile.id) void launchFromDialog(launchingProfile.id, thread);
          else showSharedSession(thread, source, launchingProfile.id);
        }}/>
      <div className="picker-footer">
        <button className="text-btn" disabled={!!busy} onClick={() => void launchFromDialog(launchingProfile.id, undefined, true)}>
          <Terminal size={15}/>{t('Open standard CLI history', 'Otwórz historię zwykłego CLI')}<ArrowUpRight size={14}/>
        </button>
        <small>{t('Uses the account currently signed in to the standard CLI.', 'Otwiera historię na koncie zalogowanym w zwykłym CLI.')}</small>
      </div>
      {toast?.error && <p className="picker-error" role="alert">{toast.text}</p>}
    </Modal>}
    {overlay?.type === 'profile' && <ProfileForm profile={overlay.profile} cli={cli} t={t} close={() => setOverlay(null)} send={send}/>}
    {overlay?.type === 'remove' && <Modal title={t('Remove profile', 'Usuń profil')} close={() => setOverlay(null)}>
      <p>{t('Remove this profile and sign out of its managed CLI environment?', 'Usunąć profil i wylogować jego zarządzane środowisko CLI?')}</p><strong>{overlay.profile.name}</strong>
      <div className="modal-actions"><button className="btn" onClick={() => setOverlay(null)}>{t('Cancel', 'Anuluj')}</button>
        <button className="btn danger" onClick={async () => { if (await send('remove', { id: overlay.profile.id }) !== false) setOverlay(null); }}>{t('Remove profile', 'Usuń profil')}</button></div>
    </Modal>}
    {overlay?.type === 'clear' && <Modal title={t('Clear activity history?', 'Wyczyścić historię?')} close={() => setOverlay(null)}>
      <p>{t('This permanently deletes local activity records.', 'Spowoduje to trwałe usunięcie lokalnych zdarzeń.')}</p><div className="modal-actions"><button className="btn" onClick={() => setOverlay(null)}>{t('Cancel', 'Anuluj')}</button>
        <button className="btn danger" onClick={async () => { if (await send('clear') !== false) setOverlay(null); }}>{t('Clear history', 'Wyczyść historię')}</button></div></Modal>}
    {overlay?.type === 'diagnose' && <Modal title={clientNames[overlay.key]} close={() => setOverlay(null)}>
      <div className="diagnostic">{(() => {
        const c = clients.find((client) => client.key === overlay.key)!;
        return <>
          <p>{t('Last scan', 'Ostatnie sprawdzenie')} · {formatDate(lastScan, language)}</p>
          <dl><dt>{t('Installation', 'Instalacja')}</dt><dd>{c.detected ? t('Detected', 'Wykryto') : t('Unavailable', 'Niedostępne')}</dd>
            <dt>{t('Version', 'Wersja')}</dt><dd>{c.version || '—'}</dd><dt>{t('Extension', 'Rozszerzenie')}</dt><dd>{c.extension || '—'}</dd>
            <dt>{t('Active account', 'Aktywne konto')}</dt><dd>{c.key === 'cli' && activeCli.length ? activeCli.map((p) => p.name).join(', ') : t('Unconfirmed', 'Niepotwierdzone')}</dd></dl>
          <p>{c.key === 'cli' ? t('Managed sign-in and usage require Codex CLI 0.172.0.', 'Zarządzane logowanie i limity wymagają Codex CLI 0.172.0.')
            : t('Use the account menu in the official client to change sign-in. Usage and active accounts are unavailable here.', 'Użyj menu konta w oficjalnym kliencie, aby się zalogować. Limity i aktywne konto są tutaj niedostępne.')}</p>
        </>;
      })()}</div><div className="modal-actions"><button className="btn" disabled={!!busy} onClick={() => void send('scan')}><RefreshCw size={15}/>{t('Rescan', 'Sprawdź ponownie')}</button></div></Modal>}
    {overlay?.type === 'command' && <Modal title={t('Search', 'Szukaj')} close={() => setOverlay(null)}>
      <label className="field-search command-input"><Search size={17}/><input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Find a page or account…', 'Znajdź ekran lub konto…')}/><kbd>Esc</kbd></label>
      <div className="command-list">
        {routes.filter((name) => title(name).toLowerCase().includes(query.toLowerCase())).map((name) => <button key={name} onClick={() => navigate(name)}><Command size={15}/>{title(name)}<ArrowRight size={13}/></button>)}
        {profiles.filter((p) => matches(p, query)).map((p) => <button key={p.id} onClick={() => { setRoute('Accounts'); setOverlay({ type: 'profile', profile: p }); }}><UsersRound size={15}/>{accountOption(p.name, p, t, language)}<ArrowRight size={13}/></button>)}
        {!query && <button onClick={add}><Plus size={15}/>{t('Add account', 'Dodaj konto')}<ArrowRight size={13}/></button>}
      </div></Modal>}
    {toast && !launchingProfile && !usingAccount && !sharingSession && !chatAccount && <div role={toast.error ? 'alert' : 'status'} className={'toast' + (toast.error ? ' error' : '')}>{toast.error ? <CircleAlert size={18}/> : <Check size={18}/>}<span>{toast.text}</span><button className="icon-btn" aria-label={t('Dismiss', 'Zamknij')} onClick={() => setToast(null)}><X size={15}/></button></div>}
  </div>;
}

function ProfileForm({ profile, cli, t, close, send }: { profile?: Profile; cli: boolean; t: Text; close: () => void; send: Send }) {
  const [fields, setFields] = useState<Fields>({ name: profile?.name ?? '', color: profile?.color ?? colors[0], avatar: profile?.avatar ?? '' });
  const [created, setCreated] = useState('');
  const [saving, setSaving] = useState(false);
  const title = profile ? t('Edit profile', 'Edytuj profil') : t('Add account', 'Dodaj konto');
  return <Modal title={title} close={close}>
    {created ? <>
      <div className="wizard-check"><Check size={23}/></div><h3>{t('Profile created', 'Utworzono profil')}</h3>
      <p>{t('Continue in your browser to sign in to ChatGPT with the official OpenAI flow.', 'Przejdź do przeglądarki, aby zalogować się do ChatGPT oficjalną metodą OpenAI.')}</p>
      {!cli && <p className="muted">{t('Install Codex CLI 0.172.0 and scan integrations to enable sign-in.', 'Zainstaluj Codex CLI 0.172.0 i przeskanuj integracje, aby włączyć logowanie.')}</p>}
      <div className="modal-actions"><button className="btn" onClick={close}>{t('Done for now', 'Zakończ na razie')}</button>
        <button className="btn primary" disabled={!cli} onClick={() => { close(); void send('login', { id: created }); }}>{t('Sign in with OpenAI', 'Zaloguj przez OpenAI')}<ExternalLink size={14}/></button></div>
    </> : <form onSubmit={async (event) => {
      event.preventDefault(); if (!fields.name.trim() || saving) return;
      setSaving(true);
      const value = await send(profile ? 'edit' : 'add', { ...fields, id: profile?.id });
      setSaving(false);
      if (value === false) return;
      if (profile) close();
      else if (typeof value === 'string') setCreated(value);
    }}>
      <p>{profile ? t('Customize this local profile.', 'Spersonalizuj ten lokalny profil.') : t('Create a local profile, then connect your ChatGPT account.', 'Utwórz profil lokalny, a następnie połącz konto ChatGPT.')}</p>
      <label className="form-field">{t('Profile name', 'Nazwa profilu')}<input autoFocus required maxLength={60} value={fields.name} placeholder={t('e.g. Personal workspace', 'np. Obszar prywatny')} onChange={(e) => setFields({ ...fields, name: e.target.value })}/></label>
      <label className="form-field">{t('Avatar initials (optional)', 'Inicjały awatara (opcjonalne)')}<input maxLength={4} value={fields.avatar} onChange={(e) => setFields({ ...fields, avatar: e.target.value })}/></label>
      {!profile && <label className="form-field">{t('ChatGPT workspace from /status (optional)', 'ChatGPT workspace z /status (opcjonalnie)')}<input value={fields.workspaceId ?? ''} maxLength={36} pattern="[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}" onChange={(e) => setFields({ ...fields, workspaceId: e.target.value.trim() })}/></label>}
      <fieldset><legend>{t('Profile color', 'Kolor profilu')}</legend><div className="swatches">{colors.map((color) => <button type="button" key={color} className={'swatch ' + color} aria-label={color} aria-pressed={fields.color === color} onClick={() => setFields({ ...fields, color })}>{fields.color === color && <Check size={17}/>}</button>)}</div></fieldset>
      <div className="modal-actions"><button type="button" className="btn" onClick={close}>{t('Cancel', 'Anuluj')}</button>
        <button className="btn primary" disabled={!fields.name.trim() || saving}>{profile ? t('Save changes', 'Zapisz zmiany') : t('Continue', 'Kontynuuj')}<ArrowRight size={15}/></button></div>
    </form>}
  </Modal>;
}

createRoot(document.getElementById('root')!).render(<App/>);
