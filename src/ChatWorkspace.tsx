import { memo, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, Folder, LoaderCircle, MessageSquare, ShieldAlert, Square, X } from 'lucide-react';
import Markdown from 'react-markdown';
import type { Chat, ChatApproval, ChatMessage, Payload } from './model';

type Text = (en: string, pl: string) => string;
type Send = (action: string, data?: Payload) => Promise<unknown>;

const caption = (chat: Chat) => chat.title || chat.project.split(/[\\/]/).filter(Boolean).at(-1) || chat.project;
const notices = {
  disconnected: ['Codex disconnected. Reopen the session from history to continue.', 'Połączenie z Codexem zostało przerwane. Wznów sesję z historii, aby kontynuować.'],
  failed: ['Codex could not finish this response.', 'Codex nie dokończył odpowiedzi.'],
  interrupted: ['Response stopped.', 'Odpowiedź zatrzymana.'],
  unsupported: ['Codex requested an interaction that this chat does not support.', 'Codex poprosił o interakcję, której ten czat nie obsługuje.'],
} satisfies Record<NonNullable<Chat['notice']>, [string, string]>;

const Message = memo(function Message({ message, you }: { message: ChatMessage; you: string }) {
  return <article className={'chat-message ' + message.role}>
    <strong className="chat-speaker">{message.role === 'user' ? you : 'Codex'}</strong>
    <div className="chat-bubble">{message.role === 'user'
      ? <div className="chat-user-text">{message.text}</div>
      : <Markdown skipHtml components={{
        a: ({ children }) => <span className="chat-link-text">{children}</span>,
        img: ({ alt }) => <span>{alt}</span>,
      }}>{message.text}</Markdown>}</div>
  </article>;
}, (previous, current) => previous.you === current.you &&
  previous.message.role === current.message.role && previous.message.text === current.message.text);

function Approval({ approval, chat, t, send }: { approval: ChatApproval; chat: Chat; t: Text; send: Send }) {
  const [pending, setPending] = useState(false);
  async function decide(action: 'chatAccept' | 'chatDecline') {
    setPending(true);
    try { await send(action, { id: chat.id, value: approval.token }); }
    finally { setPending(false); }
  }
  return <div className="chat-approval" role="group" aria-label={t('Codex approval', 'Zgoda dla Codexa')}>
    <strong><ShieldAlert size={16}/> {approval.kind === 'command'
      ? t('Allow this command?', 'Zezwolić na to polecenie?')
      : t('Allow these file changes?', 'Zezwolić na zmiany plików?')}</strong>
    {approval.reason && <p>{approval.reason}</p>}
    {approval.host && <p>{t('Network host', 'Host sieciowy')} <code>{approval.host}</code></p>}
    {approval.cwd && <p>{t('Working directory', 'Katalog roboczy')} <code>{approval.cwd}</code></p>}
    {approval.root && <p>{t('Requested directory', 'Katalog objęty zgodą')} <code>{approval.root}</code></p>}
    {approval.command && <pre>{approval.command}</pre>}
    {!!approval.files.length && <ul>{approval.files.map((file, index) => <li key={index}><code>{file}</code></li>)}</ul>}
    <div className="button-row">
      <button className="btn" disabled={pending} onClick={() => void decide('chatDecline')}>{t('Decline', 'Odrzuć')}</button>
      <button className="btn primary" disabled={pending || !approval.canAccept} onClick={() => void decide('chatAccept')}>
        {t('Allow once', 'Zezwól raz')}
      </button>
    </div>
  </div>;
}

function ChatPane({ chat, draft, setDraft, t, send, update }: {
  chat: Chat; draft: string; setDraft: (value: string) => void; t: Text; send: Send; update: (chat: Chat) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const restoreScroll = useRef<{ height: number; top: number; first: string | undefined } | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(false);
  const [changingModel, setChangingModel] = useState(false);
  const ready = !chat.disconnected && !chat.running && !sending && !changingModel;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const restore = restoreScroll.current;
    if (restore && restore.first !== chat.messages[0]?.id) {
      el.scrollTop = restore.top + el.scrollHeight - restore.height;
      restoreScroll.current = null;
    } else if (pinned.current && !restore) el.scrollTop = el.scrollHeight;
  }, [chat]);
  async function older() {
    const el = scroller.current;
    if (!el || loading) return;
    restoreScroll.current = { height: el.scrollHeight, top: el.scrollTop, first: chat.messages[0]?.id };
    setLoading(true);
    try {
      const result = await send('chatOlder', { id: chat.id }) as Chat | false;
      if (result) update(result);
      if (!result || result.messages[0]?.id === restoreScroll.current?.first) restoreScroll.current = null;
    } finally { setLoading(false); }
  }
  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!ready || !draft.trim()) return;
    setSending(true);
    pinned.current = true;
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    try {
      const result = await send('chatSend', { id: chat.id, value: draft }) as Chat | false;
      if (result) {
        update(result);
        setDraft('');
      }
    } finally { setSending(false); }
  }
  async function changeModel(value?: string) {
    setChangingModel(true);
    try {
      const result = await send(value ? 'chatSelectModel' : 'chatModels', { id: chat.id, value }) as Chat | false;
      if (result) update(result);
    } finally { setChangingModel(false); }
  }
  return <div className="panel chat-panel">
    <div className="chat-heading">
      <span className="chat-heading-icon"><MessageSquare size={19}/></span>
      <div className="truncate"><h2>{caption(chat)}</h2>
        <div className="chat-meta" title={chat.project}><Folder size={13}/><span>{chat.project}</span></div>
      </div>
      <div className="chat-settings">
        <span className="chat-account" title={chat.account}>{chat.account}</span>
        <div className="chat-model">
          <label>{t('Model', 'Model')}
            <select value={chat.model} disabled={!ready || !chat.models?.length}
              onChange={(event) => void changeModel(event.target.value)}>
              {(!chat.model || !chat.models?.some(({ id }) => id === chat.model)) &&
                <option value={chat.model} disabled>{chat.model || t('Default', 'Domyślny')}</option>}
              {chat.models?.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          {chat.models === null && !chat.disconnected && <button className="text-btn" disabled={!ready} onClick={() => void changeModel()}>
            {t('Reload models', 'Wczytaj modele')}
          </button>}
        </div>
      </div>
    </div>
    <div className="chat-scroll" ref={scroller} aria-label={t('Conversation', 'Rozmowa')} tabIndex={0}
      onScroll={(event) => {
        const el = event.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        setAtBottom(pinned.current);
      }}>
      <div className="chat-stream">
        {chat.more && !chat.disconnected && <button className="btn chat-older" disabled={loading} onClick={() => void older()}>
          <ArrowUp size={14}/>{t('Load older messages', 'Wczytaj starsze wiadomości')}
        </button>}
        {!chat.messages.length && !chat.running && !chat.disconnected && <div className="chat-empty">
          <MessageSquare size={25}/><strong>{t('Start the conversation', 'Zacznij rozmowę')}</strong>
          <p>{t('Ask Codex about this project.', 'Zapytaj Codexa o ten projekt.')}</p>
        </div>}
        {chat.messages.map((message) => <Message key={message.id} message={message} you={t('You', 'Ty')}/>)}
      </div>
    </div>
    <div className="chat-controls">
      <div className="chat-state" role="status">
        {chat.running && <><LoaderCircle size={14} className="spin"/>{chat.approvals.length
          ? t('Waiting for approval', 'Czeka na zgodę') : t('Codex is working', 'Codex pracuje')}</>}
        {chat.notice && <span>{t(...notices[chat.notice])}</span>}
        {!atBottom && <button className="text-btn chat-jump" aria-label={t('Jump to latest message', 'Przejdź do najnowszej wiadomości')}
          onClick={() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }}><ArrowDown size={15}/></button>}
      </div>
      {chat.approvals.map((approval) => <Approval key={approval.token} approval={approval} chat={chat} t={t} send={send}/>)}
      <form className="chat-compose" onSubmit={(event) => void submit(event)}>
        <textarea aria-label={t('Message for Codex', 'Wiadomość do Codexa')}
          placeholder={t('Message Codex…', 'Napisz do Codexa…')} rows={2} value={draft} maxLength={32000}
          disabled={chat.disconnected || sending} onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}/>
        {chat.running
          ? <button type="button" className="btn" disabled={chat.stopping || !chat.interruptible} onClick={() => void send('chatInterrupt', { id: chat.id })}>
            <Square size={14}/>{t('Stop', 'Zatrzymaj')}
          </button>
          : <button className="btn primary" disabled={!ready || !draft.trim()}>
            <ArrowUp size={16}/>{t('Send', 'Wyślij')}
          </button>}
      </form>
    </div>
  </div>;
}

export function ChatWorkspace({ chats, active, select, remove, update, send, t }: {
  chats: Chat[]; active: string | null; select: (id: string | null) => void;
  remove: (id: string) => void; update: (chat: Chat) => void; send: Send; t: Text;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const chat = chats.find(({ id }) => id === active);
  async function close(tab: Chat) {
    if (tab.running && !window.confirm(t('Close this chat and stop its current response?', 'Zamknąć tę kartę i przerwać odpowiedź Codexa?'))) return;
    if (await send('chatClose', { id: tab.id }) !== true) return;
    setDrafts((previous) => {
      const rest = { ...previous };
      delete rest[tab.id];
      return rest;
    });
    remove(tab.id);
  }
  if (!chats.length) return null;
  return <div className="chat-workspace">
    <nav className="chat-tabs" aria-label={t('Open sessions', 'Otwarte sesje')}>
      <button className="btn" aria-pressed={!chat} onClick={() => select(null)}><Folder size={15}/>{t('History', 'Historia')}</button>
      {chats.map((tab) => <div className={'chat-tab' + (tab.id === active ? ' selected' : '')} key={tab.id}>
        <button className="chat-tab-select" aria-pressed={tab.id === active} onClick={() => select(tab.id)}>
          {tab.running ? <LoaderCircle size={15} className="spin"/> : <MessageSquare size={15}/>}
          <span className="truncate"><strong>{caption(tab)}</strong><small>{tab.account}</small></span>
        </button>
        <button className="icon-btn" aria-label={t('Close chat', 'Zamknij czat') + ' · ' + caption(tab)} onClick={() => void close(tab)}>
          <X size={14}/>
        </button>
      </div>)}
    </nav>
    {chat && <ChatPane key={chat.id} chat={chat} draft={drafts[chat.id] ?? ''}
      setDraft={(value) => setDrafts((current) => ({ ...current, [chat.id]: value }))} t={t} send={send} update={update}/>}
  </div>;
}
