import { useEffect, useRef, useState } from 'react';
import { Blocks, Download, FolderOpen, RefreshCw, Search } from 'lucide-react';
import { accountOption } from './AccountUsage';
import type { Payload, Profile, StandardReading } from './model';

type Props = {
  profiles: Profile[];
  t: (en: string, pl: string) => string;
  send: (action: string, data?: Payload) => Promise<unknown>;
};

const standard = 'standard';

export function Skills({ profiles, standardUsage, t, language, send }: Props & {
  standardUsage: StandardReading | null;
  language: string;
}) {
  const [target, setTarget] = useState(standard);
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const destination = profiles.some((profile) => profile.id === target) ? target : standard;
  const options = <>
    <option value={standard}>{accountOption(t('Standard Codex', 'Standardowy Codex'), standardUsage, t, language)}</option>
    {profiles.map((profile) => <option key={profile.id} value={profile.id}>{accountOption(profile.name, profile, t, language)}</option>)}
  </>;
  return <div className="skill-grid">
    <SkillInventory t={t} send={send} profiles={profiles} revision={inventoryRevision} options={options}/>
    <SkillImport t={t} send={send} destination={destination} options={options}
      chooseDestination={setTarget} onImport={() => setInventoryRevision((revision) => revision + 1)}/>
  </div>;
}

type SkillFolder = { id?: string; name: string | null; items: string[] | null };

function SkillInventory({ profiles, t, send, revision, options }: Props & { revision: number; options: React.ReactNode }) {
  const [scope, setScope] = useState('all');
  const [query, setQuery] = useState('');
  const [folders, setFolders] = useState<SkillFolder[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const service = useRef(send);
  service.current = send;
  const profileIds = profiles.map(({ id, name }) => JSON.stringify([id, name])).join('\n');
  useEffect(() => {
    let active = true;
    setLoading(true);
    void service.current('listAllSkills').then((value) => {
      if (!active) return;
      setFolders(Array.isArray(value) ? value : null);
      setLoading(false);
    });
    return () => { active = false; };
  }, [profileIds, revision, reload]);

  const currentScope = profiles.some((p) => p.id === scope) || scope === standard ? scope : 'all';
  const visibleFolders = (folders ?? []).filter(({ id }) => currentScope === 'all' || currentScope === (id ?? standard));
  const term = query.trim().toLowerCase();
  const visibleSkills = visibleFolders.flatMap(({ id, name, items }) =>
    (items ?? []).filter((skill) => skill.toLowerCase().includes(term))
      .map((skill) => ({ key: (id ?? standard) + '/' + skill, skill, name: name ?? t('Standard Codex', 'Standardowy Codex') })));

  return <section className="panel skill-panel" aria-busy={loading}>
    <div className="skill-heading"><h2>{t('Installed skills', 'Zainstalowane skille')}</h2>
      <button className="icon-btn" aria-label={t('Reload skills', 'Odśwież skille')} disabled={loading}
        onClick={() => setReload((count) => count + 1)}><RefreshCw size={16} className={loading ? 'spin' : ''}/></button></div>
    <div className="skill-filters">
      <label className="select-wrap"><select aria-label={t('Skills account', 'Konto skilli')} value={currentScope}
        onChange={(event) => setScope(event.target.value)}>
        <option value="all">{t('All accounts', 'Wszystkie konta')}</option>
        {options}
      </select></label>
      <label className="field-search"><Search size={15}/><input aria-label={t('Search skills', 'Szukaj skilli')}
        placeholder={t('Search skills…', 'Szukaj skilli…')} value={query} onChange={(event) => setQuery(event.target.value)}/></label>
    </div>
    {loading && !folders ? <p role="status" className="muted">{t('Loading skills…', 'Wczytywanie skilli…')}</p>
      : !folders ? <p role="alert">{t('Could not read the skills folders.', 'Nie udało się odczytać katalogów skilli.')}</p>
        : visibleSkills.length ? <ul className="skill-list">{visibleSkills.map(({ key, name, skill }) =>
          <li key={key}><Blocks size={17}/><div><strong>{skill}</strong><small>{name}</small></div></li>)}</ul>
          : <p className="muted">{t('No skills match this view.', 'Brak skilli pasujących do tego widoku.')}</p>}
    {visibleFolders.filter(({ items }) => !items).map(({ id, name }) => <p role="status" key={id ?? standard}>
      {t('Could not read folder for', 'Nie udało się odczytać katalogu dla')} {name ?? t('Standard Codex', 'Standardowy Codex')}
    </p>)}
  </section>;
}

function SkillImport({ destination, chooseDestination, options, onImport, t, send }: Pick<Props, 't' | 'send'> & {
  destination: string;
  options: React.ReactNode;
  chooseDestination: (id: string) => void;
  onImport: () => void;
}) {
  const [link, setLink] = useState('');
  const [importing, setImporting] = useState(false);
  const [batch, setBatch] = useState<{ imported: number; skipped: number; failed: string[] } | null>(null);
  const id = destination === standard ? undefined : destination;

  async function installAll() {
    setImporting(true);
    setBatch(null);
    try {
      const result = await send('importRepositorySkills', { id });
      if (result && typeof result === 'object') {
        setBatch(result as NonNullable<typeof batch>);
        onImport();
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
        onImport();
      }
    } finally {
      setImporting(false);
    }
  }

  return <section className="panel skill-panel">
      <h2>{t('Import skills', 'Importuj skille')}</h2>
      <label className="form-field">{t('Install into', 'Zainstaluj w')}
        <select value={destination} disabled={importing} onChange={(event) => {
          setBatch(null);
          chooseDestination(event.target.value);
        }}>
          {options}
        </select>
      </label>
      <form className="skill-link-form" onSubmit={(event) => { event.preventDefault(); void install(); }}>
      <label className="form-field">{t('GitHub link', 'Link z GitHuba')}
        <input type="url" required maxLength={1024} value={link} disabled={importing}
          placeholder="https://github.com/…" aria-describedby="skill-link-help" onChange={(event) => setLink(event.target.value)}/>
      </label>
      <p id="skill-link-help" className="muted">{t('A public GitHub folder imports the full skill. A SKILL.md link imports only that file. Use sources you trust.',
          'Link do publicznego katalogu na GitHubie importuje cały skill. Link do SKILL.md importuje sam plik. Korzystaj z zaufanych źródeł.')}</p>
      <button className="btn primary" disabled={!link.trim() || importing}>
        {importing ? <RefreshCw size={16} className="spin"/> : <Download size={16}/>}
        {importing ? t('Importing…', 'Importowanie…') : t('Import skill', 'Importuj skill')}
      </button>
      </form>
      <RepositorySkills t={t} send={send} importing={importing} install={install} installAll={installAll}/>
      {batch && <p role="status">
        {t(`Imported or updated ${batch.imported} · Skipped ${batch.skipped} · Failed ${batch.failed.length}`,
          `Zaimportowano lub zaktualizowano ${batch.imported} · Pominięto ${batch.skipped} · Błędy ${batch.failed.length}`)}
        {batch.failed.length > 0 && ' · ' + batch.failed.join(', ')}
      </p>}
  </section>;
}

type Repository = { folder: string; items: string[] };

function RepositorySkills({ t, send, importing, install, installAll }: Pick<Props, 't' | 'send'> & {
  importing: boolean;
  install: (name: string) => Promise<void>;
  installAll: () => Promise<void>;
}) {
  const [repository, setRepository] = useState<Repository | null>(null);
  const [loading, setLoading] = useState(true);
  const service = useRef(send);
  service.current = send;
  useEffect(() => {
    let active = true;
    void service.current('listRepositorySkills').then((result) => {
      if (!active) return;
      setRepository(result && typeof result === 'object' ? result as Repository : null);
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function load(choose: boolean) {
    setLoading(true);
    try {
      const result = await send(choose ? 'chooseSkillsRepository' : 'listRepositorySkills');
      if (result && typeof result === 'object') setRepository(result as Repository);
    } finally {
      setLoading(false);
    }
  }

  return <section className="repository-skills" aria-busy={loading}>
    <div className="skill-heading">
      <h3>{t('Local repository', 'Lokalne repozytorium')}</h3>
      <div className="button-row">
        {!!repository?.items.length && <button className="btn primary" disabled={loading || importing} onClick={() => void installAll()}>
          <Download size={16}/>{t('Import all', 'Importuj wszystkie')}
        </button>}
        {repository && <button className="icon-btn" aria-label={t('Reload repository skills', 'Odśwież skille z repozytorium')}
          disabled={loading || importing} onClick={() => void load(false)}><RefreshCw size={16}/></button>}
        <button className="btn" disabled={loading || importing} onClick={() => void load(true)}>
          <FolderOpen size={16}/>{t('Choose repository', 'Wybierz repozytorium')}
        </button>
      </div>
    </div>
    {loading ? <p role="status" className="muted">{t('Reading repository skills…', 'Odczytywanie skilli z repozytorium…')}</p>
      : !repository ? <p className="muted">{t('Choose a local repository to find skills in .agents/skills.', 'Wybierz lokalne repozytorium, aby odczytać skille z .agents/skills.')}</p>
      : <>
        <p className="muted repository-path">{repository.folder}</p>
        {repository.items.length === 0 ? <p className="muted">{t('No skills found in .agents/skills.', 'Nie znaleziono skilli w .agents/skills.')}</p>
          : <ul className="skill-list">{repository.items.map((name) => <li key={name}><Blocks size={17}/><span>{name}</span>
            <button className="btn" disabled={importing} onClick={() => void install(name)}><Download size={15}/>{t('Import', 'Importuj')}</button>
          </li>)}</ul>}
      </>}
  </section>;
}
