import { useEffect, useState } from 'react';
import { accountOption } from './AccountUsage';
import { ChartNoAxesCombined, Clock3, Terminal } from 'lucide-react';
import { formatDate, relative, type Profile, type UsageWindow } from './model';

type Text = (en: string, pl: string) => string;

export function UsageDashboard({ profiles, t, language, onLaunch }: {
  profiles: Profile[];
  t: Text;
  language: string;
  onLaunch?: (id: string) => void;
}) {
  const [account, setAccount] = useState('all');
  const [windowType, setWindowType] = useState('all');
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const windowLabel = (w: UsageWindow) => {
    const duration = w.minutes === 10080 ? t('Weekly', 'Tygodniowy')
      : w.minutes ? w.minutes % 60 ? w.minutes + ' min' : w.minutes / 60 + ' h'
        : w.key.endsWith('primary') ? t('Primary', 'Główny') : t('Secondary', 'Dodatkowy');
    return w.scope ? w.scope + ' · ' + duration : duration;
  };
  const isFresh = (p: Profile, w: UsageWindow) => p.auth === 'signedIn' && p.state !== 'stale' &&
    p.updated !== null && now - p.updated <= 900000 && (w.reset === null || w.reset > now);
  const rows = profiles.flatMap((profile) => profile.windows.map((window) => ({ profile, window, label: windowLabel(window) })));
  const types = [...new Set(rows.map(({ label }) => label))];
  const scope = profiles.some((p) => p.id === account) ? account : 'all';
  const selectedType = types.includes(windowType) ? windowType : 'all';
  const readings = rows.filter(({ profile, label }) => (scope === 'all' || profile.id === scope) &&
    (selectedType === 'all' || selectedType === label));
  const chart = [...readings].sort((a, b) => Number(isFresh(b.profile, b.window)) -
    Number(isFresh(a.profile, a.window)) || b.window.used - a.window.used);
  const resets = readings.filter(({ profile, window }) => window.reset && isFresh(profile, window))
    .sort((a, b) => a.window.reset! - b.window.reset!);
  const candidates = profiles.filter((p) => ['available', 'near'].includes(p.state) && (scope === 'all' || scope === p.id))
    .flatMap((profile) => {
      const windows = profile.windows.filter((w) => !w.scope);
      return windows.length && windows.every((w) => isFresh(profile, w))
        ? [{ profile, left: 100 - Math.max(...windows.map((w) => w.used)) }] : [];
    }).sort((a, b) => b.left - a.left);
  const best = candidates[0];
  const percent = (value: number) => new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 }).format(value / 100);

  return <section className="usage-dashboard">
    <div className="toolbar">
      <label className="select-wrap"><select aria-label={t('Usage account', 'Konto w limitach')} value={scope} onChange={(e) => setAccount(e.target.value)}>
        <option value="all">{t('All accounts', 'Wszystkie konta')}</option>
        {profiles.map((p) => <option key={p.id} value={p.id}>{accountOption(p.name, p, t, language)}</option>)}
      </select></label>
      <label className="select-wrap"><select aria-label={t('Limit window', 'Okno limitu')} value={selectedType} onChange={(e) => setWindowType(e.target.value)}>
        <option value="all">{t('All limit windows', 'Wszystkie okna limitu')}</option>
        {types.map((type) => <option key={type}>{type}</option>)}
      </select></label>
    </div>
    {best && <div className="panel usage-highlight">
      <div><span className="muted">{t('Most capacity for a new session', 'Największy zapas na nową sesję')}</span>
        <strong>{best.profile.name} · {t(percent(best.left) + ' left', 'Pozostało ' + percent(best.left))}</strong>
        <small>{t('Based on the most used standard limit window.', 'Na podstawie najbardziej wykorzystanego standardowego okna limitu.')}</small></div>
      {onLaunch && <button className="btn" onClick={() => onLaunch(best.profile.id)}><Terminal size={15}/>{t('Open session', 'Otwórz sesję')}</button>}
    </div>}
    <div className="usage-dashboard-grid">
      <section className="panel analytics-panel">
        <h2><ChartNoAxesCombined size={18}/>{t('Usage comparison', 'Porównanie zużycia')}</h2>
        <div className="usage-axis" aria-hidden="true"><span>0%</span><span>50%</span><span>100%</span></div>
        {!chart.length && <p className="muted">{t('Refresh to load limit readings for this selection.', 'Odśwież limity, aby wczytać pomiary dla tego wyboru.')}</p>}
        {chart.map(({ profile, window, label }) => {
          const stale = !isFresh(profile, window);
          return <div className="meter chart-reading" key={profile.id + '/' + window.key}>
            <div><span>{profile.name} · {label}{stale && <small> · {t('Old reading', 'Starszy pomiar')}</small>}</span><strong>{percent(window.used)}</strong></div>
            <div className="track" role="progressbar" aria-label={profile.name + ' · ' + label}
              aria-valuemin={0} aria-valuemax={100} aria-valuenow={window.used}>
              <span className={stale ? 'muted' : window.used >= 100 ? 'red' : window.used >= 80 ? 'amber' : 'indigo'}
                style={{ width: window.used + '%' }}/>
            </div>
          </div>;
        })}
      </section>
      <section className="panel analytics-panel">
        <h2><Clock3 size={18}/>{t('Upcoming resets', 'Najbliższe resety')}</h2>
        {resets.length ? <ol className="reset-list">{resets.map(({ profile, window, label }) =>
          <li key={profile.id + '/' + window.key}><div><strong>{profile.name}</strong><small>{label}</small></div>
            <div><strong>{relative(window.reset, language, now)}</strong><small>{formatDate(window.reset, language)}</small></div></li>
        )}</ol> : <p className="muted">{t('No upcoming resets in fresh readings.', 'Brak nadchodzących resetów w aktualnych pomiarach.')}</p>}
      </section>
    </div>
  </section>;
}
