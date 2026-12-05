import type { Category, Recipe } from '@recipes/core';
import { useEffect, useState } from 'react';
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

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    const draft = id
      ? api<Recipe>(`/api/recipes/${id}`).then(recipeToDraft)
      : Promise.resolve(peekPendingDraft() ?? emptyDraft());
    Promise.all([draft, api<Category[]>('/api/categories')])
      .then(([d, categories]) => {
        if (cancelled) return;
        setState({ kind: 'ready', draft: d, categories });
      })
      .catch((e: unknown) => {
        if (!cancelled) setState(e instanceof ApiError && e.status === 404 ? { kind: 'missing' } : { kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.kind === 'loading') return <p>Načítavam…</p>;
  if (state.kind === 'error') return <p role="alert" className="error">Recept sa nepodarilo načítať.</p>;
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
    const photoDropped = d.photo?.kind === 'remote' && saved.photo === null;
    navigate(`/recept/${saved.id}`, photoDropped ? { state: { photoDropped: true } } : undefined);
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
