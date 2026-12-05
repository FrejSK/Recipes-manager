import type { Category, ExtractResponse, Recipe } from '@recipes/core';
import { describe, expect, it, vi } from 'vitest';

import {
  draftToFormData,
  emptyDraft,
  extractedToDraft,
  recipeToDraft,
  validateDraft,
  type RecipeDraft,
} from '../../src/client/lib/draft';
import { clearPendingDraft, peekPendingDraft, setPendingDraft } from '../../src/client/lib/draft-store';
import { fromFormState, newGroup, newIngredient, newStep, toFormState } from '../../src/client/lib/form-state';
import { parseAmount, parseInteger } from '../../src/client/lib/parse-amount';

const categories: Category[] = [
  { id: 'c1', name: 'Polievky', sortOrder: 0 },
  { id: 'c2', name: 'Hlavné jedlá', sortOrder: 1 },
];

describe('parseAmount / parseInteger', () => {
  it('accepts decimal comma and dot', () => {
    expect(parseAmount('1,5')).toBe(1.5);
    expect(parseAmount(' 2.25 ')).toBe(2.25);
    expect(parseAmount('0,5')).toBe(0.5);
  });
  it('returns null for empty or invalid input', () => {
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('abc')).toBeNull();
  });
  it('rounds integers and bounds them to 0..100000', () => {
    expect(parseInteger('2,6')).toBe(3);
    expect(parseInteger('-1')).toBeNull();
    expect(parseInteger('100001')).toBeNull();
  });
});

describe('toFormState / fromFormState', () => {
  it('round-trips a draft, showing decimals with a comma', () => {
    const base: RecipeDraft = {
      ...emptyDraft(),
      title: 'Guláš',
      servings: 4,
      ingredientGroups: [
        { name: 'Cesto', items: [{ amount: 0.5, amountMax: null, unit: 'kg', name: 'múka', note: 'hladká' }] },
      ],
      steps: ['Uvar.'],
      notes: 'Pozn.',
    };
    const f = toFormState(base);
    expect(f.groups[0].items[0].amount).toBe('0,5');
    expect(f.servings).toBe('4');
    expect(fromFormState(f, base)).toEqual(base);
  });

  it('drops blank ingredient rows, blank steps and empty unnamed groups; parses 0,5', () => {
    const f = toFormState(emptyDraft());
    const filled = { ...newIngredient(), amount: '0,5', name: 'mlieko' };
    f.title = '  Palacinky ';
    f.groups = [
      { ...newGroup(), items: [newIngredient(), filled] },
      newGroup(),
      { ...newGroup(), name: 'Plnka' },
    ];
    f.steps = [{ ...newStep(), text: ' Zmiešaj ' }, newStep()];
    const d = fromFormState(f, emptyDraft());
    expect(d.title).toBe('Palacinky');
    expect(d.ingredientGroups).toEqual([
      { name: null, items: [{ amount: 0.5, amountMax: null, unit: null, name: 'mlieko', note: null }] },
      { name: 'Plnka', items: [] },
    ]);
    expect(d.steps).toEqual(['Zmiešaj']);
  });
});

describe('draft helpers', () => {
  it('extractedToDraft maps categories, photo and file sources', () => {
    URL.createObjectURL ??= () => '';
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    const res: ExtractResponse = {
      recipe: {
        title: 'Kapustnica', servings: 6, prepMinutes: null, cookMinutes: null, totalMinutes: null,
        ingredientGroups: [], steps: ['Uvar.'], categoryNames: ['Polievky', 'Neznáma'],
      },
      photoUrl: 'https://x.sk/p.jpg',
    };
    const blob = new Blob(['a']);
    const d = extractedToDraft(res, categories, { kind: 'images', files: [blob] });
    expect(d.categoryIds).toEqual(['c1']);
    expect(d.photo).toEqual({ kind: 'remote', url: 'https://x.sk/p.jpg' });
    expect(d.sourceImages).toEqual([{ kind: 'file', file: blob, previewUrl: 'blob:x' }]);
    expect(d.ingredientGroups).toEqual([{ name: null, items: [] }]);
    vi.restoreAllMocks();
  });

  it('recipeToDraft turns image ids into stored refs', () => {
    const r: Recipe = {
      ...emptyDraft(), title: 'X', id: 'r1', createdAt: '', updatedAt: '', photo: 'p1', sourceImages: ['s1'],
    };
    const d = recipeToDraft(r);
    expect(d.photo).toEqual({ kind: 'stored', id: 'p1' });
    expect(d.sourceImages).toEqual([{ kind: 'stored', id: 's1' }]);
    expect(d).not.toHaveProperty('id');
  });

  it('requires a title', () => {
    expect(validateDraft({ ...emptyDraft(), title: '  ' })).toBe('Recept musí mať názov.');
    expect(validateDraft({ ...emptyDraft(), title: 'A' })).toBeNull();
  });

  it('draft store keeps the draft until cleared', () => {
    const d = { ...emptyDraft(), title: 'Z' };
    setPendingDraft(d);
    expect(peekPendingDraft()).toBe(d);
    expect(peekPendingDraft()).toBe(d);
    clearPendingDraft();
    expect(peekPendingDraft()).toBeNull();
  });
});

describe('draftToFormData', () => {
  const file = new Blob(['x'], { type: 'image/jpeg' });
  const read = (fd: FormData) => JSON.parse(fd.get('recipe') as string);

  it('puts files in fields f0, f1... and references them as uploads', () => {
    const d: RecipeDraft = {
      ...emptyDraft(), title: 'A',
      photo: { kind: 'file', file, previewUrl: 'blob:1' },
      sourceImages: [{ kind: 'file', file, previewUrl: 'blob:2' }, { kind: 'remote', url: 'https://x/y.jpg' }],
    };
    const fd = draftToFormData(d, 'create');
    const p = read(fd);
    expect(p.photo).toEqual({ kind: 'upload', field: 'f0' });
    expect(p.sourceImages).toEqual([{ kind: 'upload', field: 'f1' }, { kind: 'remote', url: 'https://x/y.jpg' }]);
    expect(fd.get('f0')).toBeInstanceOf(Blob);
    expect(fd.get('f1')).toBeInstanceOf(Blob);
    expect(fd.get('f2')).toBeNull();
  });

  it('keeps stored refs on update', () => {
    const d: RecipeDraft = {
      ...emptyDraft(), title: 'A',
      photo: { kind: 'stored', id: 'p1' }, sourceImages: [{ kind: 'stored', id: 's1' }],
    };
    const p = read(draftToFormData(d, 'update'));
    expect(p.photo).toEqual({ kind: 'stored', id: 'p1' });
    expect(p.sourceImages).toEqual([{ kind: 'stored', id: 's1' }]);
  });

  it('refuses stored refs when creating', () => {
    expect(() => draftToFormData({ ...emptyDraft(), photo: { kind: 'stored', id: 'p1' } }, 'create')).toThrow();
    expect(() =>
      draftToFormData({ ...emptyDraft(), sourceImages: [{ kind: 'stored', id: 's1' }] }, 'create'),
    ).toThrow();
  });
});
