import { useState, type FormEvent } from 'react';

import { api, ApiError } from '../api';
import { useMe } from '../auth';
import { readTheme, setTheme, type ThemeChoice } from '../lib/theme';

const THEME_OPTIONS: { value: ThemeChoice; label: string }[] = [
  { value: 'auto', label: 'Automaticky' },
  { value: 'light', label: 'Svetlý' },
  { value: 'dark', label: 'Tmavý' },
];

const ERROR_TEXTS: Record<string, string> = {
  invalid_credentials: 'Aktuálne heslo nie je správne.',
  weak_password: 'Heslo musí mať aspoň 8 znakov.',
  too_many_attempts: 'Priveľa pokusov. Skús to o 15 minút.',
};

export default function AccountPage() {
  const { me, refresh, logout } = useMe();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [theme, setThemeState] = useState<ThemeChoice>(readTheme);

  if (!me) return null;
  const { hasPassword } = me;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    setBusy(true);
    try {
      const json = hasPassword ? { currentPassword, newPassword } : { newPassword };
      await api<void>('/api/account/password', { method: 'POST', json });
      setCurrentPassword('');
      setNewPassword('');
      setDone(true);
      await refresh();
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError((code && ERROR_TEXTS[code]) || 'Heslo sa nepodarilo zmeniť.');
    } finally {
      setBusy(false);
    }
  }

  const action = hasPassword ? 'Zmeniť heslo' : 'Nastaviť heslo';

  return (
    <div className="page">
      <h1>Účet</h1>
      <fieldset className="theme-switch">
        <legend>Vzhľad</legend>
        <div className="theme-options">
          {THEME_OPTIONS.map((option) => (
            <label key={option.value} className="theme-option">
              <input
                type="radio"
                name="theme"
                value={option.value}
                checked={theme === option.value}
                onChange={() => {
                  setThemeState(option.value);
                  setTheme(option.value);
                }}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="card account-card">
        <p>
          <strong>{me.name}</strong>
        </p>
        <p className="muted">{me.email}</p>
      </div>
      <h2>{action}</h2>
      <form onSubmit={(e) => void submit(e)}>
        {hasPassword && (
          <label>
            Aktuálne heslo
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </label>
        )}
        <label>
          Nové heslo
          <input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {done && (
          <p role="status" className="success">
            Heslo bolo zmenené.
          </p>
        )}
        <button type="submit" disabled={busy}>
          {action}
        </button>
      </form>
      <button type="button" className="link-button" onClick={() => void logout()}>
        Odhlásiť
      </button>
    </div>
  );
}
