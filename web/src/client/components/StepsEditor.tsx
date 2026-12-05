import { newStep, type FormStep } from '../lib/form-state';

type Props = { steps: FormStep[]; onChange(steps: FormStep[]): void };

export default function StepsEditor({ steps, onChange }: Props) {
  const setText = (i: number, text: string) => onChange(steps.map((s, j) => (j === i ? { ...s, text } : s)));
  const remove = (i: number) => onChange(steps.filter((_, j) => j !== i));
  const move = (i: number, delta: number) => {
    const j = i + delta;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="editor-list">
      {steps.map((s, i) => (
        <div key={s.key} className="step-row">
          <span className="step-num">{i + 1}.</span>
          <textarea
            aria-label={`Krok ${i + 1}`}
            placeholder={`Krok ${i + 1}`}
            value={s.text}
            onChange={(e) => setText(i, e.target.value)}
          />
          <div className="row-actions">
            <button type="button" className="icon-button" aria-label="Posunúť hore" disabled={i === 0} onClick={() => move(i, -1)}>
              ▲
            </button>
            <button
              type="button"
              className="icon-button"
              aria-label="Posunúť dole"
              disabled={i === steps.length - 1}
              onClick={() => move(i, 1)}
            >
              ▼
            </button>
            <button type="button" className="icon-button danger" aria-label="Zmazať krok" onClick={() => remove(i)}>
              ✕
            </button>
          </div>
        </div>
      ))}
      <button type="button" className="link-add" onClick={() => onChange([...steps, newStep()])}>
        Pridať krok
      </button>
    </div>
  );
}
