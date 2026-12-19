import type { Me, UserStatus } from '../shared/api-types';
import { seedDefaultCategories } from './categories-repo';
import { hashIterations, hashPassword, normalizeEmail, PASSWORD_ITERATIONS } from './crypto';

export type UserRow = {
  id: string;
  email: string;
  name: string;
  passwordHash: string | null;
  status: UserStatus;
  createdAt: string;
  approvedAt: string | null;
};

export type DbUser = {
  id: string;
  email: string;
  name: string;
  password_hash: string | null;
  status: UserStatus;
  created_at: string;
  approved_at: string | null;
};

export const USER_COLUMNS =
  'id, email, name, password_hash, status, created_at, approved_at';

export function mapUser(r: DbUser): UserRow {
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    passwordHash: r.password_hash,
    status: r.status,
    createdAt: r.created_at,
    approvedAt: r.approved_at,
  };
}

async function findOne(db: D1Database, where: string, value: string): Promise<UserRow | null> {
  const r = await db
    .prepare(`SELECT ${USER_COLUMNS} FROM users WHERE ${where} = ?`)
    .bind(value)
    .first<DbUser>();
  return r ? mapUser(r) : null;
}

export const findUserById = (db: D1Database, id: string) => findOne(db, 'id', id);
export const findUserByEmail = (db: D1Database, email: string) =>
  findOne(db, 'email', normalizeEmail(email));

export async function insertUser(
  db: D1Database,
  u: Omit<UserRow, 'id' | 'approvedAt'> & { approvedAt?: string | null },
): Promise<UserRow> {
  const row: UserRow = {
    ...u,
    id: crypto.randomUUID(),
    email: normalizeEmail(u.email),
    approvedAt: u.approvedAt ?? null,
  };
  await db
    .prepare(`INSERT INTO users (${USER_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      row.id,
      row.email,
      row.name,
      row.passwordHash,
      row.status,
      row.createdAt,
      row.approvedAt,
    )
    .run();
  return row;
}

const PATCH_COLUMNS = {
  name: 'name',
  passwordHash: 'password_hash',
  status: 'status',
  approvedAt: 'approved_at',
} as const;

export async function updateUser(
  db: D1Database,
  id: string,
  patch: Partial<Pick<UserRow, keyof typeof PATCH_COLUMNS>>,
): Promise<void> {
  const keys = (Object.keys(PATCH_COLUMNS) as (keyof typeof PATCH_COLUMNS)[]).filter(
    (k) => patch[k] !== undefined,
  );
  if (keys.length === 0) return;
  const sets = keys.map((k) => `${PATCH_COLUMNS[k]} = ?`).join(', ');
  await db
    .prepare(`UPDATE users SET ${sets} WHERE id = ?`)
    .bind(...keys.map((k) => patch[k] ?? null), id)
    .run();
}

/** Approves a user; default categories are seeded only on the first approval. */
/**
 * Re-hash a just-verified password when the stored hash uses a different cost
 * than PASSWORD_ITERATIONS. Best effort: failures are logged, never thrown.
 */
export async function rehashIfOutdated(db: D1Database, user: UserRow, password: string): Promise<void> {
  if (!user.passwordHash || hashIterations(user.passwordHash) === PASSWORD_ITERATIONS) return;
  try {
    await db
      .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
      .bind(await hashPassword(password), user.id)
      .run();
  } catch (err) {
    console.error('password rehash failed', err);
  }
}

export async function approveUser(db: D1Database, user: UserRow, now: Date): Promise<void> {
  const firstApproval = user.approvedAt === null;
  await updateUser(db, user.id, {
    status: 'approved',
    approvedAt: user.approvedAt ?? now.toISOString(),
  });
  if (firstApproval) await seedDefaultCategories(db, user.id);
}

/** True when the e-mail is in ADMIN_EMAIL (comma-separated list), whatever the account status. */
export function isListedAdminEmail(email: string, adminEmail: string): boolean {
  const e = normalizeEmail(email);
  return e !== '' && adminEmail.split(',').some((x) => normalizeEmail(x) === e);
}

/** Admin = e-mail is in ADMIN_EMAIL AND the account is approved. */
export function isAdmin(user: UserRow, adminEmail: string): boolean {
  return user.status === 'approved' && isListedAdminEmail(user.email, adminEmail);
}

export function toMe(user: UserRow, adminEmail: string, pendingCount: number): Me {
  const admin = isAdmin(user, adminEmail);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    status: user.status,
    isAdmin: admin,
    hasPassword: user.passwordHash !== null,
    pendingCount: admin ? pendingCount : 0,
  };
}

/**
 * A user approved by hand in SQL (`status = 'approved'`, `approved_at` empty) is finished like a
 * first approval: approved_at set and default categories seeded. Returns the user as it stands.
 */
export async function finishManualApproval(db: D1Database, user: UserRow, now: Date): Promise<UserRow> {
  if (user.status !== 'approved' || user.approvedAt !== null) return user;
  const at = now.toISOString();
  // Claim atomically: of several simultaneous first requests only one finishes the approval.
  const claim = await db
    .prepare("UPDATE users SET approved_at = ? WHERE id = ? AND status = 'approved' AND approved_at IS NULL")
    .bind(at, user.id)
    .run();
  if (claim.meta.changes === 1) await seedDefaultCategories(db, user.id);
  return { ...user, approvedAt: at };
}
