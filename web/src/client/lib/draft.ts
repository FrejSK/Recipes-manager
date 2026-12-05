import {
  mapCategoryNames,
  type Category,
  type ExtractResponse,
  type Recipe,
  type RecipeInput,
} from '@recipes/core';

import type { ImagePayload, RecipePayload } from '../../shared/api-types';

export type ImageRef =
  | { kind: 'stored'; id: string }
  | { kind: 'file'; file: Blob; previewUrl: string }
  | { kind: 'remote'; url: string };

export type RecipeDraft = Omit<RecipeInput, 'photo' | 'sourceImages'> & {
  photo: ImageRef | null;
  sourceImages: ImageRef[];
};

export type DraftSource =
  | { kind: 'images'; files: Blob[] }
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string };

export function emptyDraft(): RecipeDraft {
  return {
    title: '',
    servings: null,
    prepMinutes: null,
    cookMinutes: null,
    totalMinutes: null,
    ingredientGroups: [{ name: null, items: [] }],
    steps: [],
    categoryIds: [],
    notes: null,
    photo: null,
    sourceImages: [],
    sourceUrl: null,
    sourceText: null,
  };
}

export const fileRef = (file: Blob): ImageRef => ({ kind: 'file', file, previewUrl: URL.createObjectURL(file) });

export function extractedToDraft(res: ExtractResponse, categories: Category[], source: DraftSource): RecipeDraft {
  const r = res.recipe;
  return {
    title: r.title,
    servings: r.servings,
    prepMinutes: r.prepMinutes,
    cookMinutes: r.cookMinutes,
    totalMinutes: r.totalMinutes,
    ingredientGroups: r.ingredientGroups.length > 0 ? r.ingredientGroups : [{ name: null, items: [] }],
    steps: r.steps,
    categoryIds: mapCategoryNames(r.categoryNames, categories),
    notes: null,
    photo: res.photoUrl ? { kind: 'remote', url: res.photoUrl } : null,
    sourceImages: source.kind === 'images' ? source.files.map(fileRef) : [],
    sourceUrl: source.kind === 'url' ? source.url : null,
    sourceText: source.kind === 'text' ? source.text : null,
  };
}

export function recipeToDraft(r: Recipe): RecipeDraft {
  const { id: _id, createdAt: _c, updatedAt: _u, photo, sourceImages, ...rest } = r;
  return {
    ...rest,
    // Same fallback as emptyDraft/extractedToDraft, so "Pridať surovinu" has a group to add into.
    ingredientGroups: rest.ingredientGroups.length > 0 ? rest.ingredientGroups : [{ name: null, items: [] }],
    photo: photo ? { kind: 'stored', id: photo } : null,
    sourceImages: sourceImages.map((id) => ({ kind: 'stored', id })),
  };
}

export function validateDraft(d: RecipeDraft): string | null {
  return d.title.trim() === '' ? 'Recept musí mať názov.' : null;
}

/** URL to display an ImageRef. */
export function imageRefSrc(ref: ImageRef): string {
  if (ref.kind === 'stored') return `/api/images/${ref.id}`;
  if (ref.kind === 'file') return ref.previewUrl;
  return ref.url;
}

/**
 * Multipart body for POST (create) / PUT (update) /api/recipes: field `recipe` = JSON RecipePayload,
 * each new file as `f0`, `f1`, ... The server accepts `stored` refs only on PUT.
 */
export function draftToFormData(d: RecipeDraft, mode: 'create' | 'update'): FormData {
  const form = new FormData();
  let n = 0;
  const convert = (ref: ImageRef): ImagePayload => {
    if (ref.kind === 'stored') {
      if (mode === 'create') throw new Error('A new recipe cannot reference stored images.');
      return { kind: 'stored', id: ref.id };
    }
    if (ref.kind === 'remote') return { kind: 'remote', url: ref.url };
    const field = `f${n++}`;
    form.append(field, ref.file, field);
    return { kind: 'upload', field };
  };
  const payload: RecipePayload = {
    ...d,
    photo: d.photo ? convert(d.photo) : null,
    sourceImages: d.sourceImages.map(convert),
  };
  form.append('recipe', JSON.stringify(payload));
  return form;
}
