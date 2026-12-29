import type { Category } from '@recipes/core';
import { useState } from 'react';

import { SERVINGS_UNITS, servingsUnitLabel, toServingsUnit } from '../../shared/servings';
import { ApiError } from '../api';
import { fileRef, validateDraft, type ImageRef, type RecipeDraft } from '../lib/draft';
import { fromFormState, toFormState, type FormState } from '../lib/form-state';
import { useCategories } from '../lib/categories';
import { errorMessage } from '../lib/messages';
import { compressForStorage } from '../lib/prepare-images';
import CategoryNameInput from './CategoryNameInput';
import ImageRefView from './ImageRefView';
import IngredientsEditor from './IngredientsEditor';
import StepsEditor from './StepsEditor';

type Props = {
  initial: RecipeDraft;
  categories: Category[];
  onSave(d: RecipeDraft): Promise<void>;
  originals?: ImageRef[];
};

const TIME_FIELDS = [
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
  const cats = useCategories(categories);
  const [addingCategory, setAddingCategory] = useState(false);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((prev) => ({ ...prev, [key]: value }));

  const dropPhoto = () => set('photo', null);

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    try {
      set('photo', fileRef(await compressForStorage(file, 'photo')));
      setError(null);
    } catch {
      setError(errorMessage('image_unreadable'));
    }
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
            <ImageRefView key={i} alt="Originál" image={ref} />
          ))}
        </div>
      ) : null}

      <label>
        Názov
        <input value={f.title} onChange={(e) => set('title', e.target.value)} />
      </label>

      <div className="numbers">
        <label>
          Porcie
          <input inputMode="decimal" value={f.servings} onChange={(e) => set('servings', e.target.value)} />
        </label>
        <label>
          Druh porcie
          <select value={f.servingsUnit ?? ''} onChange={(e) => set('servingsUnit', toServingsUnit(e.target.value))}>
            <option value="">porcia</option>
            {SERVINGS_UNITS.map((u) => (
              <option key={u} value={u}>
                {servingsUnitLabel(u)}
              </option>
            ))}
          </select>
        </label>
        {TIME_FIELDS.map(([key, label]) => (
          <label key={key}>
            {label}
            <input inputMode="decimal" value={f[key]} onChange={(e) => set(key, e.target.value)} />
          </label>
        ))}
      </div>

      <h2>Kategórie</h2>
      <div className="chips">
        {cats.categories.map((c) => (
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
        {addingCategory ? (
          <CategoryNameInput
            label="Nová kategória"
            onSubmit={async (name) => {
              const created = await cats.create(name);
              if (!created) return false;
              setF((prev) => ({ ...prev, categoryIds: [...prev.categoryIds, created.id] }));
              setAddingCategory(false);
              return true;
            }}
            onCancel={() => setAddingCategory(false)}
          />
        ) : (
          <button
            type="button"
            className="chip chip-new"
            onClick={() => {
              cats.clearError();
              setAddingCategory(true);
            }}
          >
            + Nová kategória
          </button>
        )}
      </div>
      {cats.error && (
        <p className="error" role="alert">
          {cats.error}
        </p>
      )}

      <h2>Suroviny</h2>
      <IngredientsEditor groups={f.groups} onChange={(g) => set('groups', g)} />

      <h2>Postup</h2>
      <StepsEditor steps={f.steps} onChange={(s) => set('steps', s)} />

      <h2>Poznámky</h2>
      <textarea aria-label="Poznámky" rows={4} value={f.notes} onChange={(e) => set('notes', e.target.value)} />

      <h2>Fotka</h2>
      {f.photo ? <ImageRefView className="recipe-photo" alt="Fotka receptu" image={f.photo} /> : null}
      <div className="photo-actions">
        <label className="file-label">
          Pridať fotku
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              void pickPhoto(e.target.files?.[0]);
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
