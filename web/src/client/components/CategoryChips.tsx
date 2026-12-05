import type { Category } from '@recipes/core';

type Props = { categories: Category[]; selected: string | null; onSelect(id: string | null): void };

/** Single-select filter chips: "Všetko" plus the user's categories. */
export default function CategoryChips({ categories, selected, onSelect }: Props) {
  return (
    <div className="chips">
      <button type="button" className="chip" aria-pressed={selected === null} onClick={() => onSelect(null)}>
        Všetko
      </button>
      {categories.map((c) => (
        <button
          key={c.id}
          type="button"
          className="chip"
          aria-pressed={selected === c.id}
          onClick={() => onSelect(c.id)}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
}
