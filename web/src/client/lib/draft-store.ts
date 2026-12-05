import type { RecipeDraft } from './draft';

let pending: RecipeDraft | null = null;

/** Hands an imported draft over to the editor page opened right after. */
export function setPendingDraft(d: RecipeDraft): void {
  pending = d;
}

export function takePendingDraft(): RecipeDraft | null {
  const d = pending;
  pending = null;
  return d;
}
