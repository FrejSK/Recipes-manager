import { DEFAULT_CATEGORIES } from '@recipes/core';

/** Inserts DEFAULT_CATEGORIES unless the user already has any category. */
export async function seedDefaultCategories(db: D1Database, userId: string): Promise<void> {
  const existing = await db
    .prepare('SELECT COUNT(*) AS n FROM categories WHERE user_id = ?')
    .bind(userId)
    .first<{ n: number }>();
  if ((existing?.n ?? 0) > 0) return;
  await db.batch(
    DEFAULT_CATEGORIES.map((name, index) =>
      db
        .prepare('INSERT INTO categories (id, user_id, name, sort_order) VALUES (?, ?, ?, ?)')
        .bind(crypto.randomUUID(), userId, name, index),
    ),
  );
}
