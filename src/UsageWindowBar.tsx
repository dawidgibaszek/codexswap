import { formatDate, type UsageWindow } from './model';

type Translate = (en: string, pl: string) => string;

export function windowLabel(minutes: number | null, key: string, t: Translate, compact = false) {
  if (minutes === 10080) return compact ? t('week', 'tydz.') : t('Weekly', 'Tydzień');
  if (minutes && minutes % 60 === 0) return compact ? minutes / 60 + ' h' : t(minutes / 60 + 'h window', 'Okno ' + minutes / 60 + ' godz.');
  if (minutes) return compact ? minutes + ' min' : t(minutes + ' min window', 'Okno ' + minutes + ' min');
  return key === 'primary' ? t('Primary', 'Główne') : t('Secondary', 'Dodatkowe');
}

export function WindowBar({ window: data, stale, t, language }: { window: UsageWindow; stale: boolean; t: Translate; language: string }) {
  const label = (data.scope ? data.scope + ' · ' : '') + windowLabel(data.minutes, data.key.endsWith('primary') ? 'primary' : 'secondary', t);
  const remaining = 100 - data.used;
  const remainingPercent = new Intl.NumberFormat(language, {
    style: 'percent', maximumFractionDigits: 0, roundingMode: 'halfEven',
  }).format(remaining / 100);
  const usedPercent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 2 }).format(data.used / 100);
  const remainingText = t(remainingPercent + ' left', 'Pozostało ' + remainingPercent);
  const details = [t(usedPercent + ' used', 'Wykorzystano ' + usedPercent)];
  if (data.reset) details.push(t('Resets ', 'Reset ') + formatDate(data.reset, language));
  if (stale) details.push(t('Last reading', 'Ostatni odczyt'));
  const tone = stale ? 'muted' : data.used >= 100 ? 'red' : data.used >= 80 ? 'amber' : 'indigo';
  return (
    <div className="meter" title={details.join(' · ')}>
      <div><span>{label}</span><strong>{remainingText}</strong></div>
      <div className="track" role="progressbar" aria-label={label} aria-valuetext={remainingText}
        aria-valuenow={remaining} aria-valuemin={0} aria-valuemax={100}>
        <span className={tone} style={{ width: remaining + '%' }}/>
      </div>
      <small className="muted">{details[0]}</small>
    </div>
  );
}
