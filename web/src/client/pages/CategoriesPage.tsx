import type { Category } from '@recipes/core';
import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { api } from '../api';

const SAVE_ERROR = 'Kategóriu sa nepodarilo uložiť.';
const DELETE_ERROR = 'Kategóriu sa nepodarilo zmazať.';

export default function CategoriesPage() {
  const [cats, setCats] = useState<Category[]>([]);
  const [newName, setNewName] = useState('');
  const [editId, setEditId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setCats(await api<Category[]>('/api/categories'));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Runs a request, reloads the list on success, shows `failure` otherwise. */
  async function run(request: () => Promise<unknown>, failure: string): Promise<boolean> {
    setError(null);
    try {
      await request();
    } catch {
      setError(failure);
      return false;
    }
    await load();
    return true;
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    if (await run(() => api('/api/categories', { method: 'POST', json: { name } }), SAVE_ERROR)) setNewName('');
  }

  async function rename(e: FormEvent, id: string) {
    e.preventDefault();
    const name = editName.trim();
    if (!name) return;
    if (await run(() => api(`/api/categories/${id}`, { method: 'PUT', json: { name } }), SAVE_ERROR)) setEditId(null);
  }

  async function remove(c: Category) {
    if (!window.confirm(`Zmazať kategóriu „${c.name}“? Recepty v nej ostanú.`)) return;
    await run(() => api(`/api/categories/${c.id}`, { method: 'DELETE' }), DELETE_ERROR);
  }

  return (
    <div className="page">
      <h1>Kategórie</h1>
      <form className="row add-row" onSubmit={(e) => void add(e)}>
        <input
          aria-label="Nová kategória"
          placeholder="Nová kategória"
          maxLength={50}
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit">Pridať</button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loadFailed ? (
        <p className="error" role="alert">
          Kategórie sa nepodarilo načítať.
        </p>
      ) : (
        <ul className="category-list">
        {cats.map((c) =>
          editId === c.id ? (
            <li key={c.id} className="category-row editing">
              <form className="row" onSubmit={(e) => void rename(e, c.id)}>
                <input
                  aria-label="Názov kategórie"
                  maxLength={50}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  autoFocus
                />
                <button type="submit">Uložiť</button>
                <button type="button" onClick={() => setEditId(null)}>
                  Zrušiť
                </button>
              </form>
            </li>
          ) : (
            <li key={c.id} className="category-row">
              <span className="grow">{c.name}</span>
              <button
                type="button"
                onClick={() => {
                  setEditId(c.id);
                  setEditName(c.name);
                  setError(null);
                }}
              >
                Premenovať
              </button>
              <button type="button" className="danger" onClick={() => void remove(c)}>
                Zmazať
              </button>
            </li>
          ),
        )}
        </ul>
      )}
    </div>
  );
}
