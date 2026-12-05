import type { Category, ExtractRequest, ExtractResponse } from '@recipes/core';
import { useEffect, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router';

import { api, ApiError } from '../api';
import { extractedToDraft, fileRef } from '../lib/draft';
import { clearPendingDraft, setPendingDraft } from '../lib/draft-store';
import { clearPendingImport, peekPendingImport, type DraftSourceInput } from '../lib/import-store';
import { errorMessage, type ImportErrorCode } from '../lib/messages';
import { compressForStorage, prepareForExtract } from '../lib/prepare-images';

type Status = { kind: 'loading' } | { kind: 'error'; code: ImportErrorCode };

const LOCAL_ERRORS = ['image_too_long', 'too_many_images', 'image_unreadable'];

function errorCode(e: unknown): ImportErrorCode {
  if (e instanceof ApiError) return e.code;
  if (e instanceof Error && LOCAL_ERRORS.includes(e.message)) return e.message as ImportErrorCode;
  return 'ai_failed';
}

async function buildRequest(src: DraftSourceInput, categories: string[]): Promise<ExtractRequest> {
  if (src.kind === 'text') return { kind: 'text', text: src.text, categories };
  if (src.kind === 'url') return { kind: 'url', url: src.url, categories };
  return { kind: 'images', images: await prepareForExtract(src.files), categories };
}

export default function ImportPage() {
  const navigate = useNavigate();
  const [input] = useState(peekPendingImport);
  const [status, setStatus] = useState<Status>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // Every attempt costs the user's daily quota. Refs survive StrictMode's simulated remount, so the
  // effect body may run twice but the request is sent once per attempt.
  const startedAttempt = useRef(-1);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!input || startedAttempt.current === attempt) return;
    startedAttempt.current = attempt;
    void (async () => {
      try {
        const cats = await api<Category[]>('/api/categories').catch(() => [] as Category[]);
        const req = await buildRequest(
          input,
          cats.map((c) => c.name),
        );
        const res = await api<ExtractResponse>('/api/extract', { method: 'POST', json: req });
        const draft = extractedToDraft(res, cats, input.kind === 'images' ? { kind: 'images', files: [] } : input);
        if (input.kind === 'images') {
          const sources = await Promise.all(input.files.map((f) => compressForStorage(f, 'source')));
          draft.sourceImages = sources.map(fileRef);
        }
        if (!mounted.current) return;
        setPendingDraft(draft);
        clearPendingImport();
        navigate('/novy', { replace: true });
      } catch (e) {
        if (mounted.current) setStatus({ kind: 'error', code: errorCode(e) });
      }
    })();
  }, [input, attempt, navigate]);

  if (!input) return <Navigate to="/pridat" replace />;

  const retry = () => {
    setStatus({ kind: 'loading' });
    setAttempt((a) => a + 1);
  };

  const fillManually = () => {
    clearPendingDraft();
    clearPendingImport();
    navigate('/novy', { replace: true });
  };

  if (status.kind === 'loading') return <p role="status">Čítam recept…</p>;
  return (
    <div>
      <p role="alert" className="error">
        {errorMessage(status.code)}
      </p>
      <div className="detail-actions">
        <button type="button" className="primary" onClick={retry}>
          Skúsiť znova
        </button>
        <button type="button" className="link-button" onClick={fillManually}>
          Vyplniť ručne
        </button>
      </div>
    </div>
  );
}
