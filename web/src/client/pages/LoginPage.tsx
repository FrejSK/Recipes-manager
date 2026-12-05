import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';

import type { Me } from '../../shared/api-types';
import { api, ApiError } from '../api';
import { useMe } from '../auth';

const ERROR_TEXTS: Record<string, string> = {
  invalid_credentials: 'Nesprávny e-mail alebo heslo.',
  too_many_attempts: 'Priveľa pokusov. Skús to o 15 minút.',
  email_taken: 'Tento e-mail už je zaregistrovaný. Prihlás sa.',
  bad_request: 'Skontroluj e-mail a meno.',
  weak_password: 'Heslo musí mať aspoň 8 znakov.',
  network: 'Nepodarilo sa spojiť so serverom.',
};
const GENERIC_ERROR = 'Niečo sa pokazilo. Skús to znova.';

export default function LoginPage() {
  const { me, refresh } = useMe();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [registering, setRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(params.get('chyba') === 'google' ? 'Prihlásenie cez Google sa nepodarilo.' : null);
  const [busy, setBusy] = useState(false);

  if (me && me.status === 'approved') return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (registering) {
        await api<Me>('/api/auth/register', { method: 'POST', json: { email, name, password } });
      } else {
        await api<Me>('/api/auth/login', { method: 'POST', json: { email, password } });
      }
      await refresh();
      navigate('/');
    } catch (err) {
      const code = err instanceof ApiError ? err.code : undefined;
      setError((code && ERROR_TEXTS[code]) || GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container login-page">
      <h1>Recepty</h1>
      <a className="button google-button" href="/api/auth/google">
        Prihlásiť sa cez Google
      </a>
      <form onSubmit={(e) => void submit(e)}>
        {registering && (
          <label>
            Meno
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
          </label>
        )}
        <label>
          E-mail
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label>
          Heslo
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={registering ? 'new-password' : 'current-password'}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy}>
          {registering ? 'Zaregistrovať sa' : 'Prihlásiť sa'}
        </button>
      </form>
      <button
        type="button"
        className="link-button"
        onClick={() => {
          setRegistering(!registering);
          setError(null);
        }}
      >
        {registering ? 'Už máš účet? Prihlás sa' : 'Nemáš účet? Zaregistruj sa'}
      </button>
    </main>
  );
}
