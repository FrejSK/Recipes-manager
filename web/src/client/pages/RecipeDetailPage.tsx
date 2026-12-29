import { formatIngredient, type Category } from '@recipes/core';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';

import type { WebRecipe } from '../../shared/api-types';
import { servingsUnitLabel } from '../../shared/servings';
import { api, ApiError } from '../api';
import { formatDuration } from '../lib/format-duration';
import { useWakeLock } from '../lib/wake-lock';

type State =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'error' }
  | { kind: 'ready'; recipe: WebRecipe; categories: Category[] };

export default function RecipeDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const photoDropped = (useLocation().state as { photoDropped?: boolean } | null)?.photoDropped === true;
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [portions, setPortions] = useState(1);
  const [viewing, setViewing] = useState<string | null>(null);
  const [deleteFailed, setDeleteFailed] = useState(false);

  useWakeLock(true);

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    Promise.all([api<WebRecipe>(`/api/recipes/${id}`), api<Category[]>('/api/categories')])
      .then(([recipe, categories]) => {
        if (cancelled) return;
        setPortions(recipe.servings ?? 1);
        setState({ kind: 'ready', recipe, categories });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setState(e instanceof ApiError && e.status === 404 ? { kind: 'missing' } : { kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (state.kind === 'loading') return <p>Načítavam…</p>;
  if (state.kind === 'error') return <p role="alert" className="error">Recept sa nepodarilo načítať.</p>;
  if (state.kind === 'missing') {
    return (
      <div>
        <p>Recept sa nenašiel.</p>
        <Link to="/">Späť na recepty</Link>
      </div>
    );
  }

  const { recipe, categories } = state;
  const factor = recipe.servings ? portions / recipe.servings : 1;
  const catNames = recipe.categoryIds
    .map((cid) => categories.find((c) => c.id === cid)?.name)
    .filter((n): n is string => !!n);
  const total =
    recipe.totalMinutes ??
    (recipe.prepMinutes === null && recipe.cookMinutes === null
      ? null
      : (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0));
  const times: [string, number | null][] = [
    ['Príprava', recipe.prepMinutes],
    ['Varenie', recipe.cookMinutes],
    ['Spolu', total],
  ];

  const remove = async () => {
    if (!window.confirm(`Zmazať recept „${recipe.title}“?`)) return;
    try {
      await api<void>(`/api/recipes/${recipe.id}`, { method: 'DELETE' });
      navigate('/');
    } catch {
      setDeleteFailed(true);
    }
  };

  return (
    <article className="recipe-detail">
      {recipe.photo ? <img src={`/api/images/${recipe.photo}`} alt="" className="recipe-hero" /> : null}
      {photoDropped && !recipe.photo ? (
        <p role="status" className="notice">
          Fotku z pôvodnej stránky sa nepodarilo uložiť. Môžeš ju pridať ručne v úprave receptu.
        </p>
      ) : null}
      <header className="recipe-header">
        <h1 className="recipe-title">{recipe.title}</h1>
        <div className="meta-row">
          {catNames.length > 0 ? <p className="meta">{catNames.join(' · ')}</p> : null}
          {times.map(([label, minutes]) =>
            minutes !== null ? (
              <p key={label} className="meta">
                {label}: {formatDuration(minutes)}
              </p>
            ) : null,
          )}
        </div>
      </header>

      <div className="detail-actions">
        <Link to={`/recept/${recipe.id}/upravit`} className="button">
          Upraviť
        </Link>
        <button type="button" className="danger" onClick={() => void remove()}>
          Zmazať
        </button>
      </div>
      {deleteFailed ? (
        <p role="alert" className="error">
          Recept sa nepodarilo zmazať.
        </p>
      ) : null}

      <section className="card ingredients-card">
        <div className="card-head">
          <h2>Suroviny</h2>
          {recipe.servings !== null ? (
            <div className="portions">
              {recipe.servingsUnit ? null : <span>Porcie:</span>}
              <button
                type="button"
                aria-label="Menej porcií"
                disabled={portions <= 1}
                onClick={() => setPortions((p) => Math.max(1, p - 1))}
              >
                −
              </button>
              <span className="portions-value" data-testid="portions" aria-live="polite">
                {recipe.servingsUnit ? `${portions} ${servingsUnitLabel(recipe.servingsUnit, portions)}` : portions}
              </span>
              <button type="button" aria-label="Viac porcií" onClick={() => setPortions((p) => p + 1)}>
                +
              </button>
            </div>
          ) : null}
        </div>
        {recipe.ingredientGroups.map((g, gi) => (
          <div key={gi} className="ingredient-block">
            {g.name ? <h3>{g.name}</h3> : null}
            <ul className="ingredients">
              {g.items.map((item, ii) => {
                const { amountText, nameText } = formatIngredient(item, factor);
                return (
                  <li key={ii}>
                    {amountText ? <span className="amount">{amountText}</span> : null}
                    <span>{nameText}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>

      <section className="recipe-section">
        <h2>Postup</h2>
        <ol className="steps">
          {recipe.steps.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
      </section>

      {recipe.notes ? (
        <section className="recipe-section">
          <h2>Poznámky</h2>
          <p className="notes">{recipe.notes}</p>
        </section>
      ) : null}

      {recipe.sourceImages.length > 0 || recipe.sourceUrl ? (
        <section className="recipe-section">
          <h2>Originál</h2>
          <div className="thumbs">
            {recipe.sourceImages.map((p) => (
              <button key={p} type="button" className="thumb-button" aria-label="Zobraziť originál" onClick={() => setViewing(p)}>
                <img src={`/api/images/${p}`} alt="" className="source-thumb" />
              </button>
            ))}
          </div>
          {recipe.sourceUrl ? (
            <p>
              <a href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer">
                Zdroj
              </a>
            </p>
          ) : null}
        </section>
      ) : null}

      {viewing ? (
        <div className="lightbox" role="dialog" aria-label="Originál">
          <img src={`/api/images/${viewing}`} alt="Originál receptu" />
          <button type="button" onClick={() => setViewing(null)}>
            Zavrieť
          </button>
        </div>
      ) : null}
    </article>
  );
}
