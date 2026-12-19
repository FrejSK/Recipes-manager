import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { clearPendingDraft } from '../lib/draft-store';
import { clearPendingImport, setPendingImport, type DraftSourceInput } from '../lib/import-store';

type Step = 'choose' | 'url' | 'text';

const svgProps = {
  width: 28,
  height: 28,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
} as const;

const icons: Record<'photo' | 'url' | 'text' | 'write', ReactNode> = {
  photo: (
    <svg {...svgProps}>
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  ),
  url: (
    <svg {...svgProps}>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </svg>
  ),
  text: (
    <svg {...svgProps}>
      <rect x="6" y="4" width="12" height="17" rx="2" />
      <path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h4" />
    </svg>
  ),
  write: (
    <svg {...svgProps}>
      <path d="M4 20l1-4L16.5 4.5a2 2 0 0 1 3 3L8 19l-4 1z" />
      <path d="M14 7l3 3" />
    </svg>
  ),
};

function OptionBody({ id, icon, title, hint }: { id: string; icon: ReactNode; title: string; hint: string }) {
  return (
    <>
      <span className="add-option-icon">{icon}</span>
      <span className="add-option-text">
        <span className="add-option-title" id={id}>
          {title}
        </span>
        <span className="add-option-hint">{hint}</span>
      </span>
    </>
  );
}

export default function AddPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('choose');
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

  const back = (
    <p>
      <button type="button" className="link-button" onClick={() => setStep('choose')}>
        Späť
      </button>
    </p>
  );

  if (step === 'url') {
    return (
      <div className="add-page">
        <h1>Z odkazu na stránku</h1>
        <form
          className="add-expanded"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmedUrl !== '') start({ kind: 'url', url: fullUrl });
          }}
        >
          <label>
            Odkaz
            <input
              type="text"
              inputMode="url"
              placeholder="https://…"
              autoFocus
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <button type="submit" disabled={trimmedUrl === ''}>
            Načítať recept
          </button>
        </form>
        {back}
      </div>
    );
  }

  if (step === 'text') {
    return (
      <div className="add-page">
        <h1>Zo skopírovaného textu</h1>
        <form
          className="add-expanded"
          onSubmit={(e) => {
            e.preventDefault();
            if (trimmedText !== '') start({ kind: 'text', text: trimmedText });
          }}
        >
          <label>
            Text receptu
            <textarea rows={8} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button type="submit" disabled={trimmedText === ''}>
            Načítať recept
          </button>
        </form>
        {back}
      </div>
    );
  }

  return (
    <div className="add-page">
      <h1>Pridať recept</h1>
      <p className="add-question">Odkiaľ máš recept?</p>

      <label className="add-option">
        <input
          type="file"
          accept="image/*"
          multiple
          className="visually-hidden"
          aria-labelledby="add-photo-title"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (files.length > 0) start({ kind: 'images', files });
          }}
        />
        <OptionBody
          id="add-photo-title"
          icon={icons.photo}
          title="Z fotky alebo screenshotu"
          hint="Vyber jednu alebo viac fotiek z telefónu."
        />
      </label>

      <button type="button" className="add-option" onClick={() => setStep('url')}>
        <OptionBody id="add-url-title" icon={icons.url} title="Z odkazu na stránku" hint="Vložíš adresu stránky s receptom." />
      </button>

      <button type="button" className="add-option" onClick={() => setStep('text')}>
        <OptionBody id="add-text-title" icon={icons.text} title="Zo skopírovaného textu" hint="Vložíš text, ktorý máš skopírovaný." />
      </button>

      <button type="button" className="add-option" onClick={fillManually}>
        <OptionBody id="add-write-title" icon={icons.write} title="Napíšem sám" hint="Vyplníš prázdny formulár po svojom." />
      </button>
    </div>
  );
}
