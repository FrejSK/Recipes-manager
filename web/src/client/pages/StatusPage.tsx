import type { Me } from '../../shared/api-types';
import { useMe } from '../auth';

export default function StatusPage({ me }: { me: Me }) {
  const { logout, refresh } = useMe();
  const text = me.status === 'pending' ? 'Čakáš na schválenie. Daj vedieť správcovi.' : 'Prístup bol zamietnutý.';
  return (
    <main className="container status-page">
      <h1>Recepty</h1>
      <p>{text}</p>
      <div className="actions">
        {me.status === 'pending' && (
          <button type="button" className="primary" onClick={() => void refresh()}>
            Obnoviť
          </button>
        )}
        <button type="button" onClick={() => void logout()}>
          Odhlásiť
        </button>
      </div>
    </main>
  );
}
