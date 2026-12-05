import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, ApiError } from '../api';
import { useMe } from '../auth';

const ERROR_TEXTS: Record<string, string> = {
  invalid_token: 'Odkaz je neplatný alebo vypršal. Požiadaj správcu o nový.',
  weak_password: 'Heslo musí mať aspoň 8 znakov.',
};

export default function ResetPasswordPage() {
  const { token } = useParams();
  const { refresh } = useMe();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== repeat) {
      setError('Heslá sa nezhodujú.');
      return;
    }
    setBusy(true);
    try {
      await api('/api/auth/reset', { method: 'POST', json: { token, password } });
      await refresh();
      navigate('/');
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError((code && ERROR_TEXTS[code]) || 'Niečo sa pokazilo. Skús to znova.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container login-page">
      <h1>Nové heslo</h1>
      <form onSubmit={(e) => void submit(e)}>
        <label>
          Nové heslo
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" required />
        </label>
        <label>
          Zopakuj heslo
          <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          Nastaviť heslo
        </button>
      </form>
    </main>
  );
}
