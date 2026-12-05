import type { Category } from '@recipes/core';
import { useEffect, useRef, useState } from 'react';

import { ApiError } from '../api';
import { fileRef, imageRefSrc, validateDraft, type ImageRef, type RecipeDraft } from '../lib/draft';
import { fromFormState, toFormState, type FormState } from '../lib/form-state';
import IngredientsEditor from './IngredientsEditor';
import StepsEditor from './StepsEditor';

type Props = {
  initial: RecipeDraft;
  categories: Category[];
  onSave(d: RecipeDraft): Promise<void>;
  originals?: ImageRef[];
};

const NUMBER_FIELDS = [
  ['servings', 'Porcie'],
  ['prepMinutes', 'Čas prípravy (min)'],
  ['cookMinutes', 'Čas varenia (min)'],
  ['totalMinutes', 'Celkový čas (min)'],
] as const;

export function saveErrorText(e: unknown): string {
  return e instanceof ApiError && e.code === 'image_too_large'
    ? 'Obrázok je príliš veľký (najviac 5 MB).'
    : 'Recept sa nepodarilo uložiť.';
}

export default function RecipeForm({ initial, categories, onSave, originals }: Props) {
  const [f, setF] = useState<FormState>(() => toFormState(initial));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const created = useRef(new Set<string>());
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((prev) => ({ ...prev, [key]: value }));

  // Object URLs created here are released when the photo is replaced/removed or the form goes away.
  useEffect(() => {
    const urls = created.current;
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const dropPhoto = () => {
    if (f.photo?.kind === 'file' && created.current.delete(f.photo.previewUrl)) URL.revokeObjectURL(f.photo.previewUrl);
    set('photo', null);
  };

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    if (f.photo?.kind === 'file' && created.current.delete(f.photo.previewUrl)) URL.revokeObjectURL(f.photo.previewUrl);
    const ref = fileRef(file);
    if (ref.kind === 'file') created.current.add(ref.previewUrl);
    set('photo', ref);
  };

  const toggleCategory = (id: string) =>
    set('categoryIds', f.categoryIds.includes(id) ? f.categoryIds.filter((c) => c !== id) : [...f.categoryIds, id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const draft = fromFormState(f, initial);
    const invalid = validateDraft(draft);
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave(draft);
    } catch (err) {
      setError(saveErrorText(err));
      setSaving(false);
    }
  };

  return (
    <form className="recipe-form" onSubmit={save} noValidate>
      {originals && originals.length > 0 ? (
        <div className="originals">
          {originals.map((ref, i) => (
            <img key={i} alt="Originál" src={imageRefSrc(ref)} />
          ))}
        </div>
      ) : null}

      <label>
        Názov
        <input value={f.title} onChange={(e) => set('title', e.target.value)} />
      </label>

      <div className="numbers">
        {NUMBER_FIELDS.map(([key, label]) => (
          <label key={key}>
            {label}
            <input inputMode="decimal" value={f[key]} onChange={(e) => set(key, e.target.value)} />
          </label>
        ))}
      </div>

      <h2>Kategórie</h2>
      <div className="chips">
        {categories.map((c) => (
          <button
            key={c.id}
            type="button"
            className="chip"
            aria-pressed={f.categoryIds.includes(c.id)}
            onClick={() => toggleCategory(c.id)}
          >
            {c.name}
          </button>
        ))}
      </div>

      <h2>Suroviny</h2>
      <IngredientsEditor groups={f.groups} onChange={(g) => set('groups', g)} />

      <h2>Postup</h2>
      <StepsEditor steps={f.steps} onChange={(s) => set('steps', s)} />

      <h2>Poznámky</h2>
      <textarea aria-label="Poznámky" rows={4} value={f.notes} onChange={(e) => set('notes', e.target.value)} />

      <h2>Fotka</h2>
      {f.photo ? <img className="recipe-photo" alt="Fotka receptu" src={imageRefSrc(f.photo)} /> : null}
      <div className="photo-actions">
        <label className="file-label">
          Pridať fotku
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              pickPhoto(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
        {f.photo ? (
          <button type="button" className="link-danger" onClick={dropPhoto}>
            Odstrániť fotku
          </button>
        ) : null}
      </div>

      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={saving}>
        Uložiť
      </button>
    </form>
  );
}
