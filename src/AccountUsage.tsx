import { RotateCcw } from 'lucide-react';
import { windowLabel } from './UsageWindowBar';
import { type Profile, type StandardReading } from './model';

type Text = (en: string, pl: string) => string;
type Reading = Profile | StandardReading;

function isStale(reading: Reading) {
  return reading.state === 'stale' || !!reading.updated && Date.now() - reading.updated > 15 * 60 * 1000;
}

export function accountOption(name: string, reading: Reading | null, t: Text, language: string) {
  let limit: string;
  if (reading && 'auth' in reading && ['signedOut', 'reauth'].includes(reading.auth)) {
    limit = t('Sign in required', 'Wymaga logowania');
  } else if (!reading || !reading.updated) {
    limit = t('Limit unknown', 'Brak odczytu limitu');
  } else if (isStale(reading) || reading.windows.some((w) => !w.scope && w.reset && w.reset <= Date.now())) {
    limit = t('Limit reading outdated', 'Odczyt limitu nieaktualny');
  } else if (reading.state === 'reached') {
    limit = t('Limit reached', 'Limit wyczerpany');
  } else {
    const percent = new Intl.NumberFormat(language, { style: 'percent', maximumFractionDigits: 1 });
    const windows = reading.windows.filter((w) => !w.scope).map((w) => {
      const value = percent.format((100 - w.used) / 100);
      return t(value + ' left', value + ' wolne') + ' (' + windowLabel(w.minutes, w.key, t, true) + ')';
    });
    limit = windows.join(' · ') || t('Limit unknown', 'Brak odczytu limitu');
  }
  return name + ' · ' + limit;
}

export function ResetCredits({ reading, t, disabled, onRedeem }: {
  reading: Reading;
  t: Text;
  disabled: boolean;
  onRedeem: () => void;
}) {
  const { resetCredits, resetPending } = reading;
  const signedIn = !('auth' in reading) || reading.auth === 'signedIn';
  return <div className="reset-credits">
    <div className="reset-credit-count">
      <span>{t('Available manual resets', 'Dostępne ręczne resety')}</span>
      <strong>{resetCredits ?? t('Unknown', 'Brak danych')}</strong>
      {resetCredits != null && isStale(reading) && <small>{t('Last reading', 'Ostatni odczyt')}</small>}
    </div>
    {signedIn && (resetPending || (resetCredits ?? 0) > 0) &&
      <button className="btn reset-credit-button" disabled={disabled} onClick={onRedeem}>
        <RotateCcw size={14}/>{resetPending ? t('Check result', 'Sprawdź wynik') : t('Use reset', 'Wykorzystaj reset')}
      </button>}
  </div>;
}
