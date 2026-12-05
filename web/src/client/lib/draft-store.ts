import type { RecipeDraft } from './draft';

let pending: RecipeDraft | null = null;

/** Hands an imported draft over to the editor page opened right after. */
export function setPendingDraft(d: RecipeDraft): void {
  pending = d;
}

/** Non-consuming read (safe under StrictMode double effects); call clearPendingDraft once it is no longer needed. */
export function peekPendingDraft(): RecipeDraft | null {
  return pending;
}

export function clearPendingDraft(): void {
  pending = null;
}
