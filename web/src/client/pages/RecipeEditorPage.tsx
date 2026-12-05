import type { Category, Recipe } from '@recipes/core';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import { api, ApiError } from '../api';
import RecipeForm from '../components/RecipeForm';
import { draftToFormData, emptyDraft, recipeToDraft, type RecipeDraft } from '../lib/draft';
import { clearPendingDraft, peekPendingDraft } from '../lib/draft-store';

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'ready'; draft: RecipeDraft; categories: Category[] };

export default function RecipeEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const loaded = useRef<RecipeDraft | null>(null);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    const draft = id
      ? api<Recipe>(`/api/recipes/${id}`).then(recipeToDraft)
      : Promise.resolve(peekPendingDraft() ?? emptyDraft());
    Promise.all([draft, api<Category[]>('/api/categories')])
      .then(([d, categories]) => {
        if (cancelled) return;
        loaded.current = d;
        setState({ kind: 'ready', draft: d, categories });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState(e instanceof ApiError && e.status === 404 ? { kind: 'missing' } : { kind: 'error' });
      });
    return () => {
      cancelled = true;
      // Release preview URLs of the draft's own files (imported source images, photo).
      const d = loaded.current;
      loaded.current = null;
      if (d) for (const r of [d.photo, ...d.sourceImages]) if (r?.kind === 'file') URL.revokeObjectURL(r.previewUrl);
    };
  }, [id]);

  if (state.kind === 'loading') return <p>Načítavam…</p>;
  if (state.kind === 'error') return <p role="alert">Recept sa nepodarilo načítať.</p>;
  if (state.kind === 'missing') {
    return (
      <div>
        <p>Recept sa nenašiel.</p>
        <Link to="/">Späť na recepty</Link>
      </div>
    );
  }

  const save = async (d: RecipeDraft) => {
    const saved = await api<Recipe>(id ? `/api/recipes/${id}` : '/api/recipes', {
      method: id ? 'PUT' : 'POST',
      form: draftToFormData(d, id ? 'update' : 'create'),
    });
    if (!id) clearPendingDraft();
    navigate(`/recept/${saved.id}`);
  };

  return (
    <div>
      <h1>{id ? 'Upraviť recept' : 'Nový recept'}</h1>
      <RecipeForm
        initial={state.draft}
        categories={state.categories}
        onSave={save}
        originals={state.draft.sourceImages}
      />
    </div>
  );
}
