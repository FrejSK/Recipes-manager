import { useState } from 'react';

import { CATEGORY_NAME_MAX } from '../lib/categories';

type Props = {
  label: string;
  initial?: string;
  /** Resolves true when saved (the parent then closes the input). Empty names are never submitted. */
  onSubmit(name: string): Promise<boolean>;
  onCancel(): void;
};

const svg = {
  viewBox: '0 0 24 24',
  width: 20,
  height: 20,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/**
 * Small inline name field: Enter saves, Esc cancels. Deliberately not a <form>, because it is also used
 * inside the recipe form (nested forms are invalid and Enter must not submit the recipe).
 */
export default function CategoryNameInput({ label, initial = '', onSubmit, onCancel }: Props) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy || !value.trim()) return;
    setBusy(true);
    const ok = await onSubmit(value);
    if (!ok) setBusy(false);
  }

  return (
    <span className="chip-input">
      <input
        aria-label={label}
        placeholder={label}
        maxLength={CATEGORY_NAME_MAX}
        value={value}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            void submit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      <button type="button" className="icon-button" aria-label="Uložiť kategóriu" onClick={() => void submit()}>
        <svg {...svg}>
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      </button>
      <button type="button" className="icon-button" aria-label="Zrušiť" onClick={onCancel}>
        <svg {...svg}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </span>
  );
}
