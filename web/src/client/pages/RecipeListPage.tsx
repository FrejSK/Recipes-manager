import { filterRecipes, type Category, type Recipe } from '@recipes/core';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { api } from '../api';
import CategoryChips from '../components/CategoryChips';

export default function RecipeListPage() {
  const [recipes, setRecipes] = useState<Recipe[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api<Recipe[]>('/api/recipes'), api<Category[]>('/api/categories')])
      .then(([r, c]) => {
        if (cancelled) return;
        setRecipes(r);
        setCategories(c);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) {
    return (
      <div className="page-wide">
        <h1>Recepty</h1>
        <p role="alert" className="error">
          Recepty sa nepodarilo načítať.
        </p>
      </div>
    );
  }
  if (!recipes) {
    return (
      <div className="page-wide">
        <h1>Recepty</h1>
        <p>Načítavam…</p>
      </div>
    );
  }

  const visible = filterRecipes(recipes, query, categoryId);

  return (
    <div className="page-wide">
      <h1>Recepty</h1>
      <div className="list-actions">
        <input
          type="search"
          aria-label="Hľadať"
          placeholder="Hľadať recept…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Link to="/pridat" className="button">
          Pridať recept
        </Link>
      </div>
      <CategoryChips categories={categories} selected={categoryId} onSelect={setCategoryId} />
      {recipes.length === 0 ? (
        <p className="empty">Zatiaľ tu nie sú žiadne recepty.</p>
      ) : visible.length === 0 ? (
        <p className="empty">Nič sa nenašlo.</p>
      ) : (
        <ul className="recipe-grid">
          {visible.map((r) => (
            <li key={r.id}>
              <Link to={`/recept/${r.id}`} className="recipe-card">
                {r.photo ? (
                  <img
                    src={`/api/images/${r.photo}`}
                    alt=""
                    className="recipe-card-photo"
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <span className="recipe-card-photo recipe-card-placeholder" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      width="40"
                      height="40"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      focusable="false"
                    >
                      <path d="M3 12h18a9 9 0 0 1-18 0z" />
                      <path d="M8.5 8c0-1.2 1-1.6 1-2.8M12 8c0-1.2 1-1.6 1-2.8M15.5 8c0-1.2 1-1.6 1-2.8" />
                    </svg>
                  </span>
                )}
                <span className="recipe-card-title">{r.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
