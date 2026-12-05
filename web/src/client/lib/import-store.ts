export type DraftSourceInput =
  | { kind: 'images'; files: File[] }
  | { kind: 'text'; text: string }
  | { kind: 'url'; url: string };

let pending: DraftSourceInput | null = null;

/** Hands the user's chosen import source from the add page over to the import page. */
export function setPendingImport(src: DraftSourceInput): void {
  pending = src;
}

/** Non-consuming read (safe under StrictMode double effects). */
export function peekPendingImport(): DraftSourceInput | null {
  return pending;
}

export function clearPendingImport(): void {
  pending = null;
}
