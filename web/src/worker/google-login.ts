import { normalizeEmail } from './crypto';
import {
  approveUser,
  findUserByEmail,
  findUserByGoogleSub,
  insertUser,
  updateUser,
  type UserRow,
} from './users-repo';

export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string };

/**
 * Resolves a verified Google identity to a local account.
 * A google_sub match wins; an existing approved/blocked account with the same e-mail gets
 * Google attached (password and status stay); a pending/rejected one is taken over (password
 * removed, sessions revoked) so someone who registered another person's e-mail by password
 * cannot keep access; otherwise a new pending account is created.
 */
export async function resolveGoogleLogin(
  db: D1Database,
  profile: GoogleProfile,
  adminEmail: string,
  now: Date,
): Promise<UserRow> {
  if (profile.emailVerified === false) throw new Error('email_not_verified');
  const email = normalizeEmail(profile.email);

  let user = await findUserByGoogleSub(db, profile.sub);
  if (!user) {
    const existing = await findUserByEmail(db, email);
    if (existing) {
      // The sub lookup missed, so a linked sub here is a different Google identity: never rebind.
      if (existing.googleSub !== null) throw new Error('google_account_mismatch');
      if (existing.status === 'approved' || existing.status === 'blocked') {
        await updateUser(db, existing.id, { googleSub: profile.sub });
      } else {
        await db.batch([
          db
            .prepare(
              "UPDATE users SET password_hash = NULL, status = 'pending', name = ?, google_sub = ? WHERE id = ?",
            )
            .bind(profile.name, profile.sub, existing.id),
          db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(existing.id),
        ]);
      }
    } else {
      await insertUser(db, {
        email,
        name: profile.name,
        passwordHash: null,
        googleSub: profile.sub,
        status: 'pending',
        createdAt: now.toISOString(),
      });
    }
    user = await findUserByGoogleSub(db, profile.sub);
    if (!user) throw new Error('account not found after linking');
  }

  const admin = normalizeEmail(adminEmail);
  if (admin !== '' && email === admin && user.status !== 'approved') {
    await approveUser(db, user, now);
    user = (await findUserByGoogleSub(db, profile.sub)) ?? user;
  }
  return user;
}
