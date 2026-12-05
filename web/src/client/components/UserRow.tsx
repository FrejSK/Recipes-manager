import { useState } from 'react';

import type { AdminUser } from '../../shared/api-types';

export type UserAction = 'approve' | 'reject' | 'block';

type Props = {
  user: AdminUser;
  isSelf: boolean;
  onAction(action: UserAction): void;
  onResetLink(): Promise<string>;
};

/** 1 recept, 2-4 recepty, 0 and 5+ receptov. */
export function recipesLabel(n: number): string {
  if (n === 1) return '1 recept';
  if (n >= 2 && n <= 4) return `${n} recepty`;
  return `${n} receptov`;
}

function requestMethod(user: AdminUser): string {
  return user.hasGoogle ? 'Google – e-mail overený' : 'heslo – e-mail neoverený';
}

export default function UserRow({ user, isSelf, onAction, onResetLink }: Props) {
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function showLink() {
    setCopied(false);
    const url = await onResetLink();
    setLink(url || null);
  }

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <li className="user-row">
      <div>
        <strong>{user.name}</strong> <span className="muted">{user.email}</span>
      </div>
      <div className="muted">
        {user.status === 'pending' && (
          <>
            <span>{requestMethod(user)}</span> ·{' '}
          </>
        )}
        {new Date(user.createdAt).toLocaleString('sk-SK')}
        {user.status === 'approved' && <> · <span>{recipesLabel(user.recipeCount)}</span></>}
      </div>
      {user.status === 'pending' && <p className="muted">Over si u človeka, že žiadosť poslal naozaj on.</p>}
      {!isSelf && (
        <div className="user-actions">
          {user.status !== 'approved' && (
            <button type="button" onClick={() => onAction('approve')}>
              Schváliť
            </button>
          )}
          {user.status === 'pending' && (
            <button type="button" onClick={() => onAction('reject')}>
              Zamietnuť
            </button>
          )}
          {user.status === 'approved' && (
            <>
              <button type="button" onClick={() => void showLink()}>
                Odkaz na nové heslo
              </button>
              <button type="button" onClick={() => onAction('block')}>
                Zablokovať
              </button>
            </>
          )}
        </div>
      )}
      {link && (
        <div className="reset-link">
          <code>{link}</code>{' '}
          <button type="button" onClick={() => void copy()}>
            Kopírovať
          </button>
          {copied && <span> Skopírované.</span>}
        </div>
      )}
    </li>
  );
}
