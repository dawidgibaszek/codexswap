import { useEffect, useRef, useState } from 'react';
import { Blocks, Download, FolderOpen, RefreshCw } from 'lucide-react';
import type { Payload, Profile } from './model';

type Props = {
  profiles: Profile[];
  selected: string | null;
  demo: boolean;
  t: (en: string, pl: string) => string;
  send: (action: string, data?: Payload) => Promise<unknown>;
};

const standard = 'standard';

export function Skills({ profiles, selected, demo, t, send }: Props) {
  const [target, setTarget] = useState(selected ?? standard);
  const destination = profiles.some((profile) => profile.id === target) ? target : standard;
  return <>
    <label className="form-field skill-location">
      {t('Skills folder', 'Katalog skilli')}
      <select value={destination} onChange={(event) => setTarget(event.target.value)}>
        <option value={standard}>{t('Standard Codex', 'Standardowy Codex')}</option>
        {profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
      </select>
    </label>
    <SkillFolder key={destination} demo={demo} t={t} send={send} destination={destination}/>
  </>;
}

function SkillFolder({ destination, demo, t, send }: Pick<Props, 'demo' | 't' | 'send'> & { destination: string }) {
  const [link, setLink] = useState('');
  const [items, setItems] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [revision, setRevision] = useState(0);
  const service = useRef(send);
  service.current = send;
  const id = destination === standard ? undefined : destination;

  useEffect(() => {
    let active = true;
    setLoading(true);
    const result = demo ? Promise.resolve(['review-checklist', 'writing-guide']) : service.current('listSkills', { id });
    void result.then((value) => {
      if (!active) return;
      setItems(Array.isArray(value) ? value : null);
      setLoading(false);
    });
    return () => { active = false; };
  }, [demo, id, revision]);

  const [batch, setBatch] = useState<{ imported: number; skipped: number; failed: string[] } | null>(null);

  async function installAll() {
    setImporting(true);
    setBatch(null);
    try {
      const result = await send('importRepositorySkills', { id });
      if (result && typeof result === 'object') {
        setBatch(result as NonNullable<typeof batch>);
        setRevision((count) => count + 1);
      }
    } finally {
      setImporting(false);
    }
  }

  async function install(name?: string) {
    setImporting(true);
    try {
      if (typeof await send(name ? 'importRepositorySkill' : 'importSkill', { id, value: name ?? link.trim() }) === 'string') {
        if (!name) setLink('');
        setRevision((count) => count + 1);
      }
    } finally {
      setImporting(false);
    }
  }

  return <div className="skill-grid">
    <form className="panel skill-panel" onSubmit={(event) => { event.preventDefault(); void install(); }}>
      <h2>{t('Import from link', 'Importuj z linku')}</h2>
      <label className="form-field">{t('GitHub link', 'Link z GitHuba')}
        <input type="url" required maxLength={1024} value={link} disabled={demo || importing}
          placeholder="https://github.com/?" aria-describedby="skill-link-help" onChange={(event) => setLink(event.target.value)}/>
      </label>
      <p id="skill-link-help" className="muted">{demo ? t('Import is available in the desktop app outside demo mode.', 'Import jest dost?pny w aplikacji desktopowej poza trybem demo.')
        : t('A public GitHub folder imports the full skill. A SKILL.md link imports only that file. Use sources you trust.',
          'Link do publicznego katalogu na GitHubie importuje ca?y skill. Link do SKILL.md importuje sam plik. Korzystaj z zaufanych ?r?de?.')}</p>
      <button className="btn primary" disabled={!link.trim() || demo || importing}>
        {importing ? <RefreshCw size={16} className="spin"/> : <Download size={16}/>}
        {importing ? t('Importing?', 'Importowanie?') : t('Import skill', 'Importuj skill')}
      </button>
    </form>
    <section className="panel skill-panel" aria-busy={loading}>
      <div className="skill-heading"><h2>{t('Installed skills', 'Zainstalowane skille')}</h2>
        <button className="icon-btn" aria-label={t('Reload skills', 'Od?wie? skille')} disabled={loading || importing}
          onClick={() => setRevision((count) => count + 1)}><RefreshCw size={16}/></button></div>
      {loading ? <p role="status" className="muted">{t('Loading skills?', 'Wczytywanie skilli?')}</p>
        : !items ? <p role="alert">{t('Could not read the skills folder.', 'Nie uda?o si? odczyta? katalogu skilli.')}</p>
        : items.length === 0 ? <p className="muted">{t('This folder has no installed skills.', 'W tym katalogu nie ma zainstalowanych skilli.')}</p>
        : <ul className="skill-list">{items.map((name) => <li key={name}><Blocks size={17}/><span>{name}</span></li>)}</ul>}
    </section>
    <RepositorySkills demo={demo} t={t} send={send} importing={importing} install={install} installAll={installAll}/>
    {batch && <p className="repository-skills" role="status">
      {t(`Imported or updated: ${batch.imported}. Skipped: ${batch.skipped}. Failed: ${batch.failed.length}.`,
        `Zaimportowano lub zaktualizowano: ${batch.imported}. Pomini?to: ${batch.skipped}. B??dy: ${batch.failed.length}.`)}
      {batch.failed.length > 0 && ' ' + batch.failed.join(', ')}
    </p>}
  </div>;
}

type Repository = { folder: string; items: string[] };

function RepositorySkills({ demo, t, send, importing, install, installAll }: Pick<Props, 'demo' | 't' | 'send'> & {
  importing: boolean;
  install: (name: string) => Promise<void>;
  installAll: () => Promise<void>;
}) {
  const [repository, setRepository] = useState<Repository | null>(null);
  const [loading, setLoading] = useState(!demo);
  const service = useRef(send);
  service.current = send;
  useEffect(() => {
    let active = true;
    if (demo) {
      setRepository(null);
      setLoading(false);
    } else {
      setLoading(true);
      void service.current('listRepositorySkills').then((result) => {
        if (!active) return;
        setRepository(result && typeof result === 'object' ? result as Repository : null);
        setLoading(false);
      });
    }
    return () => { active = false; };
  }, [demo]);

  async function load(choose: boolean) {
    setLoading(true);
    try {
      const result = await send(choose ? 'chooseSkillsRepository' : 'listRepositorySkills');
      if (result && typeof result === 'object') setRepository(result as Repository);
    } finally {
      setLoading(false);
    }
  }

  return <section className="panel skill-panel repository-skills" aria-busy={loading}>
    <div className="skill-heading">
      <h2>{t('Repository skills', 'Skille z repozytorium')}</h2>
      <div className="button-row">
        {!!repository?.items.length && <button className="btn primary" disabled={demo || loading || importing} onClick={() => void installAll()}>
          <Download size={16}/>{t('Import all', 'Importuj wszystkie')}
        </button>}
        {repository && <button className="icon-btn" aria-label={t('Reload repository skills', 'Od?wie? skille z repozytorium')}
          disabled={demo || loading || importing} onClick={() => void load(false)}><RefreshCw size={16}/></button>}
        <button className="btn" disabled={demo || loading || importing} onClick={() => void load(true)}>
          <FolderOpen size={16}/>{t('Choose repository', 'Wybierz repozytorium')}
        </button>
      </div>
    </div>
    {loading ? <p role="status" className="muted">{t('Reading repository skills?', 'Odczytywanie skilli z repozytorium?')}</p>
      : !repository ? <p className="muted">{t('Choose a local repository to find skills in .agents/skills.', 'Wybierz lokalne repozytorium, aby odczyta? skille z .agents/skills.')}</p>
      : <>
        <p className="muted repository-path">{repository.folder}</p>
        {repository.items.length === 0 ? <p className="muted">{t('No skills found in .agents/skills.', 'Nie znaleziono skilli w .agents/skills.')}</p>
          : <ul className="skill-list">{repository.items.map((name) => <li key={name}><Blocks size={17}/><span>{name}</span>
            <button className="btn" disabled={importing} onClick={() => void install(name)}><Download size={15}/>{t('Import', 'Importuj')}</button>
          </li>)}</ul>}
      </>}
  </section>;
}
