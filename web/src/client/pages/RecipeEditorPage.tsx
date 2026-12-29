import type { Category } from '@recipes/core';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';

import type { WebRecipe } from '../../shared/api-types';
import { api, ApiError } from '../api';
import RecipeForm from '../components/RecipeForm';
import { draftToFormData, emptyDraft, fileRef, recipeToDraft, type RecipeDraft } from '../lib/draft';
import { clearPendingDraft, peekPendingDraft } from '../lib/draft-store';
import { clearSharedPhoto, peekSharedPhoto } from '../lib/shared-images';

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'ready'; draft: RecipeDraft; categories: Category[] };

export default function RecipeEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const withSharedPhoto = params.get('fotka') === 'zdielana';
  const [state, setState] = useState<State>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    const draft = id
      ? api<WebRecipe>(`/api/recipes/${id}`).then((r) => {
          const d = recipeToDraft(r);
          const photo = withSharedPhoto ? peekSharedPhoto() : null;
          return photo ? { ...d, photo: fileRef(photo) } : d;
        })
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
  }, [id, withSharedPhoto]);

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
    const saved = await api<WebRecipe>(id ? `/api/recipes/${id}` : '/api/recipes', {
      method: id ? 'PUT' : 'POST',
      form: draftToFormData(d, id ? 'update' : 'create'),
    });
    if (!id) clearPendingDraft();
    clearSharedPhoto();
    const photoDropped = d.photo?.kind === 'remote' && saved.photo === null;
    navigate(`/recept/${saved.id}`, photoDropped ? { state: { photoDropped: true } } : undefined);
  };

  return (
    <div>
      <h1>{id ? 'Upraviť recept' : 'Nový recept'}</h1>
      {id && withSharedPhoto && state.draft.photo?.kind === 'file' ? (
        <p role="status" className="notice">
          Zdieľaná fotka je pridaná. Potvrď ju tlačidlom Uložiť.
        </p>
      ) : null}
      <RecipeForm
        initial={state.draft}
        categories={state.categories}
        onSave={save}
        originals={state.draft.sourceImages}
      />
    </div>
  );
}
