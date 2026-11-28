import { useEffect, useRef, useState } from 'react';
import { accountOption } from './AccountUsage';
import { ArrowDownUp, ArrowUpRight, CircleAlert, Folder, MessageSquare, RefreshCw, Search, Star, Terminal, Trash2 } from 'lucide-react';
import { errors, formatDate, relative, type Payload, type Profile, type Session } from './model';

type Page = {
  profile: string;
  phase: 'idle' | 'loading' | 'ready' | 'error';
  items: Session[];
  more: boolean;
  unavailable?: { id: string; error: string }[];
};

const emptyPage: Page = { profile: '', phase: 'idle', items: [], more: false };

const sorts = ['recent', 'oldest', 'name', 'account', 'favorites'] as const;
type Sort = typeof sorts[number];

const sessionName = (item: Session) => item.name || item.cwd.split(/[\\/]/).filter(Boolean).at(-1) || item.cwd;

export function Sessions({ profiles, profileId, chooseProfile, cli, busy, send, t, language, onResume, onShare, onChat }: {
  profiles: Profile[];
  profileId: string;
  chooseProfile: (id: string) => void;
  cli: boolean;
  busy: boolean;
  send: (action: string, data?: Payload) => Promise<unknown>;
  t: (en: string, pl: string) => string;
  language: string;
  onResume?: (id: string, source: string) => void;
  onShare?: (id: string, source: string) => void;
  onChat?: (id: string, source: string) => void;
}) {
  const [page, setPage] = useState<Page>(emptyPage);
  const [query, setQuery] = useState('');
  const [favorites, setFavorites] = useState(false);
  const [sort, setSort] = useState<Sort>('recent');
  const deleting = useRef(false);
  const sequence = useRef(0);
  const refreshOnReturn = useRef(false);
  const current = page.profile === profileId ? page : emptyPage;
  const service = useRef(send);
  service.current = send;

  async function load(more = false) {
    const requested = ++sequence.current;
    setPage({ ...current, profile: profileId, phase: 'loading' });
    const result = await send('sessions', { id: profileId, value: more }) as Pick<Page, 'items' | 'more' | 'unavailable'> | false;
    if (requested !== sequence.current) return;
    setPage((previous) => result ? { ...result, profile: profileId, phase: 'ready' } : { ...previous, phase: 'error' });
  }

  useEffect(() => {
    if (current.phase !== 'loading') return;
    const requested = sequence.current;
    let active = true;
    async function showCached() {
      const cached = await service.current('sessionsCached', { id: profileId }) as Pick<Page, 'items' | 'more'> | false;
      if (!active || requested !== sequence.current || !cached || !cached.items.length) return;
      setPage((previous) => previous.phase === 'loading'
        ? { ...previous, items: cached.items, more: cached.more } : previous);
    }
    void showCached();
    const timer = setInterval(() => void showCached(), 750);
    return () => { active = false; clearInterval(timer); };
  }, [current.phase, profileId]);

  useEffect(() => {
    if (profileId && cli && !busy && current.phase !== 'loading' && (current.phase === 'idle' || refreshOnReturn.current)) {
      refreshOnReturn.current = false;
      void load();
    }
  });

  useEffect(() => {
    const onFocus = () => {
      if (deleting.current || !profileId || !cli || (!onResume && document.querySelector('dialog[open]'))) return;
      if (busy || current.phase === 'loading') refreshOnReturn.current = true;
      else void load();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  });

  const items = current.items.filter((item) => (!favorites || item.favorite) &&
    [item.name, item.cwd, item.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const account = (item: Session) => item.source === 'desktop' ? 'Codex Desktop'
    : profiles.find((profile) => profile.id === (item.source ?? profileId))?.name ?? '';
  items.sort((a, b) => {
    switch (sort) {
      case 'oldest': return a.updatedAt - b.updatedAt;
      case 'name': return sessionName(a).localeCompare(sessionName(b), language) || b.updatedAt - a.updatedAt;
      case 'account': return account(a).localeCompare(account(b), language) || b.updatedAt - a.updatedAt;
      case 'favorites': return Number(b.favorite) - Number(a.favorite) || b.updatedAt - a.updatedAt;
      default: return b.updatedAt - a.updatedAt;
    }
  });
  const date = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' });

  async function remove(item: Session, source: string) {
    if (deleting.current) return;
    deleting.current = true;
    try {
      if (await send('deleteSession', { id: source, thread: item.id }) !== true) return;
      refreshOnReturn.current = true;
      setPage((previous) => ({ ...previous,
        items: previous.items.filter((row) => row.id !== item.id || (row.source ?? previous.profile) !== source),
      }));
    } finally {
      deleting.current = false;
    }
  }

  const refreshing = current.phase === 'loading' || (cli && !!profileId && current.phase === 'idle');
  const profile = profiles.find((item) => item.id === profileId);
  const empty = !profileId ? t('Add an account to see its managed sessions.', 'Dodaj konto, aby zobaczyć jego zarządzane sesje.')
    : !cli ? t('A supported Codex CLI is required to read this history.', 'Do odczytu historii potrzebna jest obsługiwana wersja Codex CLI.')
      : refreshing ? t('Loading recent sessions…', 'Wczytywanie ostatnich sesji…')
        : current.phase === 'error' ? t('Could not read this profile’s sessions. Try Refresh.', 'Nie udało się odczytać sesji profilu. Spróbuj odświeżyć.')
          : current.items.length ? t('No sessions match the filters.', 'Brak sesji pasujących do filtrów.')
            : t('This profile has no saved local sessions yet.', 'Ten profil nie ma jeszcze zapisanych lokalnych sesji.');

  return <>
    <div className="toolbar">
      <label className="select-wrap"><Folder size={15}/><select aria-label={t('Session profile', 'Profil sesji')} value={profileId} onChange={(event) => {
        sequence.current++;
        setPage(emptyPage);
        chooseProfile(event.target.value);
      }}>
        <option value="all">{t('Shared history', 'Wspólna historia')}</option>
        {profiles.map((item) => <option value={item.id} key={item.id}>{accountOption(item.name, item, t, language)}</option>)}
      </select></label>
      <button className="btn" disabled={!profileId || !cli || busy || current.phase === 'loading'} onClick={() => void load()}>
        <RefreshCw size={15} className={refreshing ? 'spin' : ''}/>{t('Refresh sessions', 'Odśwież sesje')}
      </button>
      {!onResume && <button className="btn" aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Star size={15}/>{t('Favorites', 'Ulubione')}</button>}
      <label className="select-wrap"><ArrowDownUp size={15}/><select aria-label={t('Sort sessions', 'Sortuj sesje')} value={sort}
        onChange={(event) => setSort(event.target.value as Sort)}>
        <option value="recent">{t('Most recent activity', 'Ostatnia aktywność od najnowszej')}</option>
        <option value="oldest">{t('Oldest activity', 'Ostatnia aktywność od najstarszej')}</option>
        <option value="name">{t('Session name A–Z', 'Nazwa sesji A–Z')}</option>
        <option value="account">{t('Account A–Z', 'Konto A–Z')}</option>
        <option value="favorites">{t('Favorites first', 'Ulubione najpierw')}</option>
      </select></label>
      <label className="field-search"><Search size={15}/><input placeholder={t('Find a session…', 'Znajdź sesję…')} value={query} onChange={(e) => setQuery(e.target.value)}/></label>
    </div>
    {current.more && sort !== 'recent' && <p className="muted session-sort-note">
      {t('Sorting applies to the loaded sessions.', 'Sortowanie obejmuje wczytane sesje.')}
    </p>}
    {current.phase === 'error' && items.length > 0 && <div className="notice"><CircleAlert size={16}/>{t('Refresh failed. Showing the last loaded list.', 'Odświeżanie nie powiodło się. Wyświetlam ostatnią wczytaną listę.')}</div>}
    {!!current.unavailable?.length && <div className="notice" role="status">
      <CircleAlert size={16}/>
      <div>
        <strong>{t('Could not read history for these accounts', 'Nie udało się odczytać historii tych kont')}</strong>
        {current.unavailable.map(({ id, error }) => <div key={id}>
          {profiles.find((p) => p.id === id)?.name ?? t('Account', 'Konto')} · {t(...(errors[error] ?? errors.CODEX_REQUEST_FAILED))}
        </div>)}
      </div>
    </div>}
    {onResume && profile?.running && items.length > 0 && <p className="quiet">{t('Close this profile’s open CLI windows before resuming a saved session.', 'Zamknij otwarte konsole tego profilu, aby wznowić zapisaną sesję.')}</p>}
    {items.length ? <div className={'panel sessions-list' + (onResume ? ' picker-results' : '')} aria-busy={refreshing}>{items.map((item) => {
      const source = item.source ?? profileId;
      const owner = profiles.find((p) => p.id === source);
      return <div key={source + '/' + item.id}>
      {onResume || source === 'desktop' ? <Folder size={16} className="muted"/> : <button className="icon-btn" aria-pressed={item.favorite} aria-label={t('Favorite session', 'Ulubiona sesja')} disabled={busy} onClick={async () => {
        const requested = sequence.current;
        const result = await send('favorite', { id: source, thread: item.id });
        if (result && requested === sequence.current) {
          setPage((previous) => ({ ...previous, items: previous.items.map((row) => row === item ? { ...row, favorite: !row.favorite } : row) }));
        }
      }}><Star size={17} fill={item.favorite ? 'currentColor' : 'none'}/></button>}
      <span className="truncate" title={item.cwd + ' · ' + formatDate(item.updatedAt, language) + ' · ' + item.id}>
        <strong>{sessionName(item)}</strong>
        <small>{item.source && (source === 'desktop' ? 'Codex Desktop · ' : (owner?.name ?? '') + ' · ')}{item.cwd} · {onResume ? item.id.slice(-8) : item.status === 'active' ? t('Active', 'Aktywna') : item.status === 'idle' ? t('Idle', 'Bezczynna') : t('Stored', 'Zapisana')}</small>
        <small>{t('Last active', 'Ostatnia aktywność')} · <time dateTime={new Date(item.updatedAt).toISOString()}>
          {date.format(item.updatedAt)}
        </time> · {relative(item.updatedAt, language)}</small></span>
      <div className="session-actions">
      {onChat && <button className="btn chat-row-action"
        disabled={busy || (source !== 'desktop' && owner?.auth !== 'signedIn') || !!owner?.running || item.status === 'active'}
        onClick={() => onChat(item.id, source)}><MessageSquare size={15}/>{t('Open in chat', 'Otwórz w czacie')}</button>}
      {!onResume && <>
        <button className="btn" disabled={busy} onClick={() => void send('folder', { id: source, thread: item.id })}><Folder size={15}/>{t('Folder', 'Katalog')}</button>
        <button className="btn" disabled={busy} onClick={() => void send('copySession', { id: source, thread: item.id })}>{t('Copy ID', 'Kopiuj ID')}</button>
      </>}
      {(onResume || source !== 'desktop') && <button className="btn" disabled={(!item.canResume && !onResume) || busy || !!owner?.running || item.status === 'active'} onClick={() => {
        if (onResume) onResume(item.id, source);
        else void send('open', { key: 'cli', id: source, thread: item.id });
      }}>{t('Resume', 'Wznów')}<ArrowUpRight size={14}/></button>}
      {onShare && <button className="btn" disabled={busy || item.status === 'active'} onClick={() => onShare(item.id, source)}>{t('Open with selected account', 'Otwórz na wybranym koncie')}</button>}
      {!onResume && <button className="icon-btn danger-text" aria-label={t('Delete session', 'Usuń sesję')}
        title={t('Permanently delete session', 'Usuń sesję trwale')} disabled={busy || !!owner?.running || item.status === 'active'}
        onClick={() => void remove(item, source)}><Trash2 size={17}/></button>}
      </div>
    </div>;
    })}</div> : <div className="empty panel" role="status" aria-busy={refreshing}>
      <div className="empty-icon">{current.phase === 'error' ? <CircleAlert size={21}/> : <Folder size={21}/>}</div><strong>{empty}</strong>
    </div>}
    {current.more && <button className="btn after-list-actions" disabled={busy || refreshing} onClick={() => void load(true)}>{t('Load more', 'Wczytaj więcej')}</button>}
    {!onResume && <div className="toolbar after-list-actions">
      <span className="muted">{t('Sessions created outside the Manager stay in the local Codex CLI history.', 'Sesje utworzone poza Managerem pozostają w lokalnej historii Codex CLI.')}</span>
      <button className="btn" disabled={!cli || busy} onClick={() => void send('openLocalHistory')}><Terminal size={15}/>{t('Open local CLI history', 'Otwórz lokalną historię CLI')}<ArrowUpRight size={14}/></button>
    </div>}
  </>;
}
