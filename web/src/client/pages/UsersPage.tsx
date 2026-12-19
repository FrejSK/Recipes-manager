import { useCallback, useEffect, useState } from 'react';

import type { AdminUser } from '../../shared/api-types';
import { api, ApiError } from '../api';
import { useMe } from '../auth';
import { errorMessage } from '../lib/messages';
import UserRow, { type UserAction } from '../components/UserRow';

const ACTION_ERROR = 'Akciu sa nepodarilo vykonať.';

export default function UsersPage() {
  const { me, refresh } = useMe();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setUsers(await api<AdminUser[]>('/api/admin/users'));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, action: UserAction) {
    setError(null);
    try {
      await api<AdminUser>(`/api/admin/users/${id}/${action}`, { method: 'POST' });
    } catch {
      setError(ACTION_ERROR);
      return;
    }
    await Promise.all([load(), refresh()]);
  }

  async function resetLink(id: string): Promise<string> {
    setError(null);
    try {
      return (await api<{ url: string }>(`/api/admin/users/${id}/reset-link`, { method: 'POST' })).url;
    } catch {
      setError(ACTION_ERROR);
      return '';
    }
  }

  async function remove(u: AdminUser) {
    if (!window.confirm(`Zmazať účet „${u.name}“ (${u.email})? Zmažú sa aj všetky jeho recepty a fotky. Nedá sa to vrátiť.`)) return;
    setError(null);
    try {
      await api<void>(`/api/admin/users/${u.id}`, { method: 'DELETE' });
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'cannot_change_admin' ? errorMessage(e.code) : ACTION_ERROR);
      return;
    }
    setUsers((list) => list.filter((x) => x.id !== u.id));
    await refresh();
  }

  const sections: { title: string; items: AdminUser[] }[] = [
    { title: 'Čakajú na schválenie', items: users.filter((u) => u.status === 'pending') },
    { title: 'Schválení', items: users.filter((u) => u.status === 'approved') },
    { title: 'Zamietnutí a zablokovaní', items: users.filter((u) => u.status === 'rejected' || u.status === 'blocked') },
  ];

  return (
    <div className="page">
      <h1>Používatelia</h1>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loadFailed && (
        <p className="error" role="alert">
          Používateľov sa nepodarilo načítať.
        </p>
      )}
      {sections.map(
        (s) =>
          s.items.length > 0 && (
            <section key={s.title}>
              <h2>{`${s.title} (${s.items.length})`}</h2>
              <ul className="user-list">
                {s.items.map((u) => (
                  <UserRow
                    key={u.id}
                    user={u}
                    isSelf={u.id === me?.id}
                    onAction={(a) => void act(u.id, a)}
                    onResetLink={() => resetLink(u.id)}
                    onDelete={() => void remove(u)}
                  />
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}
