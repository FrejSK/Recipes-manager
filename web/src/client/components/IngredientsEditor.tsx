import { UNIT_CODES, unitLabel, type UnitCode } from '@recipes/core';

import { newGroup, newIngredient, type FormGroup, type FormIngredient } from '../lib/form-state';

type Props = { groups: FormGroup[]; onChange(groups: FormGroup[]): void };

export default function IngredientsEditor({ groups, onChange }: Props) {
  const setGroup = (gi: number, g: FormGroup) => onChange(groups.map((x, j) => (j === gi ? g : x)));
  const setItem = (gi: number, ii: number, patch: Partial<FormIngredient>) => {
    const g = groups[gi];
    setGroup(gi, { ...g, items: g.items.map((x, j) => (j === ii ? { ...x, ...patch } : x)) });
  };
  const removeItem = (gi: number, ii: number) => {
    const g = groups[gi];
    setGroup(gi, { ...g, items: g.items.filter((_, j) => j !== ii) });
  };
  const removeGroup = (gi: number) => {
    // An empty group goes at once; one with ingredients asks first, so one click can't wipe them all.
    if (groups[gi].items.length > 0 && !window.confirm('Zmazať skupinu aj so všetkými surovinami?')) return;
    onChange(groups.filter((_, j) => j !== gi));
  };

  return (
    <div className="editor-list">
      {groups.map((g, gi) => (
        <div key={g.key} className="ingredient-group">
          <div className="row group-head">
            <input
              aria-label="Názov skupiny"
              placeholder="Názov skupiny (nepovinné)"
              value={g.name}
              onChange={(e) => setGroup(gi, { ...g, name: e.target.value })}
            />
            <button type="button" className="link-danger" aria-label="Zmazať skupinu" onClick={() => removeGroup(gi)}>
              Zmazať
            </button>
          </div>
          {g.items.map((item, ii) => (
            <div key={item.key} className="ingredient-item">
              <div className="row amounts">
                <input
                  aria-label="Množstvo"
                  placeholder="Množstvo"
                  inputMode="decimal"
                  value={item.amount}
                  onChange={(e) => setItem(gi, ii, { amount: e.target.value })}
                />
                <input
                  aria-label="Množstvo do"
                  placeholder="do"
                  inputMode="decimal"
                  value={item.amountMax}
                  onChange={(e) => setItem(gi, ii, { amountMax: e.target.value })}
                />
                <select
                  aria-label="Jednotka"
                  value={item.unit ?? ''}
                  onChange={(e) => setItem(gi, ii, { unit: (e.target.value || null) as UnitCode | null })}
                >
                  <option value="">—</option>
                  {UNIT_CODES.map((u) => (
                    <option key={u} value={u}>
                      {unitLabel(u, 1)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row name-note">
                <input
                  aria-label="Názov"
                  placeholder="Názov"
                  value={item.name}
                  onChange={(e) => setItem(gi, ii, { name: e.target.value })}
                />
                <input
                  aria-label="Poznámka"
                  placeholder="Poznámka"
                  value={item.note}
                  onChange={(e) => setItem(gi, ii, { note: e.target.value })}
                />
                <button type="button" className="icon-button danger" aria-label="Zmazať surovinu" onClick={() => removeItem(gi, ii)}>
                  ✕
                </button>
              </div>
            </div>
          ))}
          <button type="button" className="link-add" onClick={() => setGroup(gi, { ...g, items: [...g.items, newIngredient()] })}>
            Pridať surovinu
          </button>
        </div>
      ))}
      <button type="button" className="link-add" onClick={() => onChange([...groups, newGroup()])}>
        Pridať skupinu
      </button>
    </div>
  );
}
