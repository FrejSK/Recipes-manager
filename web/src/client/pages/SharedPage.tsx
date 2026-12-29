import { filterRecipes } from '@recipes/core';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import type { WebRecipe } from '../../shared/api-types';
import { api } from '../api';
import ImageRefView from '../components/ImageRefView';
import { emptyDraft, fileRef } from '../lib/draft';
import { setPendingDraft } from '../lib/draft-store';
import { setPendingImport } from '../lib/import-store';
import { errorMessage } from '../lib/messages';
import { compressForStorage } from '../lib/prepare-images';
import { clearSharedImages, readSharedImages, setSharedPhoto } from '../lib/shared-images';

/** Where images shared from another app (e.g. the phone's gallery) land: read a recipe, or use as a photo. */
export default function SharedPage() {
  const navigate = useNavigate();
  const [files, setFiles] = useState<File[] | null>(null);
  const [recipes, setRecipes] = useState<WebRecipe[] | null>(null);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    readSharedImages()
      .catch(() => [])
      .then((f) => {
        if (!cancelled) setFiles(f);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!files) return <p>Načítavam…</p>;
  if (files.length === 0) {
    return (
      <div className="add-page">
        <h1>Zdieľaný obrázok</h1>
        <p role="alert" className="error">
          Obrázok sa nepodarilo prevziať. Skús ho zdieľať znova.
        </p>
        <Link to="/pridat" className="button">
          Pridať recept
        </Link>
      </div>
    );
  }

  const leave = (to: string) => {
    void clearSharedImages();
    navigate(to, { replace: true });
  };

  const readRecipe = () => {
    setPendingImport({ kind: 'images', files });
    leave('/citam');
  };

  const chooseRecipe = async () => {
    setError(null);
    try {
      setRecipes(await api<WebRecipe[]>('/api/recipes'));
    } catch {
      setError('Recepty sa nepodarilo načítať.');
    }
  };

  /** recipeId null = start a new recipe with this photo. */
  const attachPhoto = async (recipeId: string | null) => {
    setError(null);
    let photo: Blob;
    try {
      photo = await compressForStorage(files[0]!, 'photo');
    } catch {
      setError(errorMessage('image_unreadable'));
      return;
    }
    if (recipeId === null) {
      setPendingDraft({ ...emptyDraft(), photo: fileRef(photo) });
      leave('/novy');
    } else {
      setSharedPhoto(photo);
      leave(`/recept/${recipeId}/upravit?fotka=zdielana`);
    }
  };

  const failure = error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;

  if (recipes) {
    return (
      <div className="add-page">
        <h1>Ku ktorému receptu?</h1>
        {failure}
        <button type="button" className="shared-new" onClick={() => void attachPhoto(null)}>
          Nový recept s touto fotkou
        </button>
        {recipes.length > 0 ? (
          <>
            <input
              type="search"
              aria-label="Hľadať"
              placeholder="Hľadať recept…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <ul className="shared-recipes">
              {filterRecipes(recipes, query, null).map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => void attachPhoto(r.id)}>
                    {r.title}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p>
          <button type="button" className="link-button" onClick={() => setRecipes(null)}>
            Späť
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="add-page">
      <h1>{files.length === 1 ? 'Zdieľaný obrázok' : 'Zdieľané obrázky'}</h1>
      <div className="shared-preview">
        {files.map((file, i) => (
          <ImageRefView key={i} alt={`Zdieľaný obrázok ${i + 1}`} image={{ kind: 'file', file }} />
        ))}
      </div>
      <p className="add-question">Čo {files.length === 1 ? 's ním' : 's nimi'} chceš urobiť?</p>
      {failure}
      <button type="button" className="add-option" onClick={readRecipe}>
        <span className="add-option-text">
          <span className="add-option-title">Prečítať recept</span>
          <span className="add-option-hint">Napríklad zo screenshotu alebo odfotenej strany.</span>
        </span>
      </button>
      {files.length === 1 ? (
        <button type="button" className="add-option" onClick={() => void chooseRecipe()}>
          <span className="add-option-text">
            <span className="add-option-title">Použiť ako fotku jedla</span>
            <span className="add-option-hint">Vyberieš recept, ku ktorému patrí.</span>
          </span>
        </button>
      ) : null}
      <p>
        <button type="button" className="link-button" onClick={() => leave('/')}>
          Zrušiť
        </button>
      </p>
    </div>
  );
}
