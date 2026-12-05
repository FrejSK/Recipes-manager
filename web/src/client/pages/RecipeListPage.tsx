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
      <div>
        <h1>Recepty</h1>
        <p role="alert">Recepty sa nepodarilo načítať.</p>
      </div>
    );
  }
  if (!recipes) {
    return (
      <div>
        <h1>Recepty</h1>
        <p>Načítavam…</p>
      </div>
    );
  }

  const visible = filterRecipes(recipes, query, categoryId);

  return (
    <div>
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
        <p>Zatiaľ tu nie sú žiadne recepty.</p>
      ) : visible.length === 0 ? (
        <p>Nič sa nenašlo.</p>
      ) : (
        <ul className="recipe-list">
          {visible.map((r) => (
            <li key={r.id}>
              <Link to={`/recept/${r.id}`} className="recipe-row">
                {r.photo ? <img src={`/api/images/${r.photo}`} alt="" className="recipe-thumb" loading="lazy" decoding="async" /> : null}
                <span>{r.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
