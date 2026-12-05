import type { Category } from '@recipes/core';
import { useCallback, useEffect, useState } from 'react';

import { api } from '../api';

export const CATEGORY_SAVE_ERROR = 'Kategóriu sa nepodarilo uložiť.';
export const CATEGORY_DELETE_ERROR = 'Kategóriu sa nepodarilo zmazať.';
export const CATEGORY_LOAD_ERROR = 'Kategórie sa nepodarilo načítať.';
export const CATEGORY_NAME_MAX = 50;

export const deleteConfirmText = (name: string) => `Zmazať kategóriu „${name}“? Recepty v nej ostanú.`;

export type CategoryApi = {
  categories: Category[];
  /** Save/delete failure text, or null. */
  error: string | null;
  loadFailed: boolean;
  clearError(): void;
  /** Returns the created category, or null when the name is empty or saving failed. */
  create(name: string): Promise<Category | null>;
  rename(id: string, name: string): Promise<boolean>;
  /** Asks for confirmation first; true only when the category was deleted. */
  remove(c: Category): Promise<boolean>;
};

/**
 * Category list plus create/rename/delete, shared by the recipe list filter row and the recipe form.
 * With `initial` the list is taken as given; without it the hook loads `/api/categories` itself.
 */
export function useCategories(initial?: Category[]): CategoryApi {
  const [categories, setCategories] = useState<Category[]>(initial ?? []);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const hasInitial = initial !== undefined;
  useEffect(() => {
    if (hasInitial) return;
    let cancelled = false;
    api<Category[]>('/api/categories')
      .then((list) => {
        if (!cancelled) setCategories(list);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hasInitial]);

  const clearError = useCallback(() => setError(null), []);

  async function create(raw: string): Promise<Category | null> {
    const name = raw.trim();
    if (!name) return null;
    setError(null);
    try {
      const created = await api<Category>('/api/categories', { method: 'POST', json: { name } });
      setCategories((prev) => [...prev, created]);
      return created;
    } catch {
      setError(CATEGORY_SAVE_ERROR);
      return null;
    }
  }

  async function rename(id: string, raw: string): Promise<boolean> {
    const name = raw.trim();
    if (!name) return false;
    setError(null);
    try {
      await api(`/api/categories/${id}`, { method: 'PUT', json: { name } });
      setCategories((prev) => prev.map((c) => (c.id === id ? { ...c, name } : c)));
      return true;
    } catch {
      setError(CATEGORY_SAVE_ERROR);
      return false;
    }
  }

  async function remove(c: Category): Promise<boolean> {
    if (!window.confirm(deleteConfirmText(c.name))) return false;
    setError(null);
    try {
      await api(`/api/categories/${c.id}`, { method: 'DELETE' });
      setCategories((prev) => prev.filter((x) => x.id !== c.id));
      return true;
    } catch {
      setError(CATEGORY_DELETE_ERROR);
      return false;
    }
  }

  return { categories, error, loadFailed, clearError, create, rename, remove };
}
