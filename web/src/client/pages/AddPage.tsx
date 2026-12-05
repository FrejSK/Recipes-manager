import { useState } from 'react';
import { useNavigate } from 'react-router';

import { clearPendingDraft } from '../lib/draft-store';
import { clearPendingImport, setPendingImport, type DraftSourceInput } from '../lib/import-store';

type Option = 'text' | 'url';

export default function AddPage() {
  const navigate = useNavigate();
  const [open, setOpen] = useState<Option | null>(null);
  const [text, setText] = useState('');
  const [url, setUrl] = useState('');

  const start = (src: DraftSourceInput) => {
    setPendingImport(src);
    navigate('/citam');
  };

  const fillManually = () => {
    clearPendingDraft();
    clearPendingImport();
    navigate('/novy');
  };

  const trimmedText = text.trim();
  const trimmedUrl = url.trim();
  // A typed "www.recept.sk/…" has no scheme; the server only accepts http(s).
  const fullUrl = /^https?:\/\//i.test(trimmedUrl) ? trimmedUrl : `https://${trimmedUrl}`;

  return (
    <div className="add-page">
      <h1>Pridať recept</h1>

      <label className="add-card">
        Obrázky / screenshoty
        <input
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length > 0) start({ kind: 'images', files });
          }}
        />
      </label>

      <button type="button" className="add-card" onClick={() => setOpen('text')}>
        Vložiť text
      </button>
      {open === 'text' ? (
        <form
          className="add-expanded"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmedText !== '') start({ kind: 'text', text: trimmedText });
          }}
        >
          <label>
            Text receptu
            <textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="submit" disabled={trimmedText === ''}>
            Načítať recept
          </button>
        </form>
      ) : null}

      <button type="button" className="add-card" onClick={() => setOpen('url')}>
        Vložiť odkaz
      </button>
      {open === 'url' ? (
        <form
          className="add-expanded"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmedUrl !== '') start({ kind: 'url', url: fullUrl });
          }}
        >
          <label>
            Odkaz
            <input type="text" inputMode="url" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
          </label>
          <button type="submit" disabled={trimmedUrl === ''}>
            Načítať recept
          </button>
        </form>
      ) : null}

      <p>
        <button type="button" className="link-button" onClick={fillManually}>
          Vyplniť ručne
        </button>
      </p>
    </div>
  );
}
