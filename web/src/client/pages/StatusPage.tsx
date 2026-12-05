import type { Me } from '../../shared/api-types';
import { useMe } from '../auth';

export default function StatusPage({ me }: { me: Me }) {
  const { logout } = useMe();
  const text = me.status === 'pending' ? 'Čakáš na schválenie. Daj vedieť správcovi.' : 'Prístup bol zamietnutý.';
  return (
    <main className="container status-page">
      <h1>Recepty</h1>
      <p>{text}</p>
      <button type="button" onClick={() => void logout()}>
        Odhlásiť
      </button>
    </main>
  );
}
