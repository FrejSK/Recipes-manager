import type { Category } from '@recipes/core';
import { useState } from 'react';

import { CATEGORY_LOAD_ERROR, type CategoryApi } from '../lib/categories';
import CategoryNameInput from './CategoryNameInput';

type Props = { cats: CategoryApi; selected: string | null; onSelect(id: string | null): void };

const icon = {
  viewBox: '0 0 24 24',
  width: 18,
  height: 18,
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

/**
 * Filter chips ("Všetko" plus the user's categories) with inline management: "+ Nová" adds a category,
 * "Upraviť" switches the chips to rename/delete mode (no filtering while editing).
 */
export default function CategoryChips({ cats, selected, onSelect }: Props) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);

  function toggleEditing() {
    setEditing((e) => !e);
    setRenamingId(null);
    cats.clearError();
  }

  async function remove(c: Category) {
    if ((await cats.remove(c)) && selected === c.id) onSelect(null);
  }

  return (
    <div className="chips-block">
      <div className="chips">
        {!editing && (
          <button type="button" className="chip" aria-pressed={selected === null} onClick={() => onSelect(null)}>
            Všetko
          </button>
        )}
        {cats.categories.map((c) =>
          !editing ? (
            <button
              key={c.id}
              type="button"
              className="chip"
              aria-pressed={selected === c.id}
              onClick={() => onSelect(c.id)}
            >
              {c.name}
            </button>
          ) : renamingId === c.id ? (
            <CategoryNameInput
              key={c.id}
              label="Názov kategórie"
              initial={c.name}
              onSubmit={async (name) => {
                const ok = await cats.rename(c.id, name);
                if (ok) setRenamingId(null);
                return ok;
              }}
              onCancel={() => setRenamingId(null)}
            />
          ) : (
            <span key={c.id} className="chip-edit">
              <span className="chip-edit-name">{c.name}</span>
              <button
                type="button"
                className="icon-button"
                aria-label={`Premenovať ${c.name}`}
                onClick={() => {
                  cats.clearError();
                  setRenamingId(c.id);
                }}
              >
                <svg {...icon}>
                  <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />
                  <path d="M14.5 6.5l3 3" />
                </svg>
              </button>
              <button
                type="button"
                className="icon-button danger"
                aria-label={`Zmazať ${c.name}`}
                onClick={() => void remove(c)}
              >
                <svg {...icon}>
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </span>
          ),
        )}
        {adding ? (
          <CategoryNameInput
            label="Nová kategória"
            onSubmit={async (name) => {
              const created = await cats.create(name);
              if (created) setAdding(false);
              return created !== null;
            }}
            onCancel={() => setAdding(false)}
          />
        ) : (
          <button
            type="button"
            className="chip chip-new"
            onClick={() => {
              cats.clearError();
              setAdding(true);
            }}
          >
            + Nová
          </button>
        )}
        <button type="button" className="link-button" onClick={toggleEditing}>
          {editing ? 'Hotovo' : 'Upraviť'}
        </button>
      </div>
      {cats.error && (
        <p className="error" role="alert">
          {cats.error}
        </p>
      )}
      {cats.loadFailed && (
        <p className="error" role="alert">
          {CATEGORY_LOAD_ERROR}
        </p>
      )}
    </div>
  );
}
