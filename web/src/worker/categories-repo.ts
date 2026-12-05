import { type Category, DEFAULT_CATEGORIES } from '@recipes/core';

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

export async function listCategories(db: D1Database, userId: string): Promise<Category[]> {
  const { results } = await db
    .prepare(
      'SELECT id, name, sort_order AS sortOrder FROM categories WHERE user_id = ? ORDER BY sort_order, id',
    )
    .bind(userId)
    .all<Category>();
  return results;
}

/** Appends a category after the user's last one. */
export async function createCategory(
  db: D1Database,
  userId: string,
  name: string,
): Promise<Category> {
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO categories (id, user_id, name, sort_order)
       SELECT ?, ?, ?, COALESCE(MAX(sort_order), -1) + 1 FROM categories WHERE user_id = ?`,
    )
    .bind(id, userId, name, userId)
    .run();
  const row = await db
    .prepare('SELECT id, name, sort_order AS sortOrder FROM categories WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .first<Category>();
  if (!row) throw new Error('category insert failed');
  return row;
}

/** Returns false when the category does not exist or belongs to another user. */
export async function renameCategory(
  db: D1Database,
  userId: string,
  id: string,
  name: string,
): Promise<boolean> {
  const r = await db
    .prepare('UPDATE categories SET name = ? WHERE id = ? AND user_id = ?')
    .bind(name, id, userId)
    .run();
  return r.meta.changes > 0;
}

/** Recipe links go away via ON DELETE CASCADE; recipes stay. */
export async function deleteCategory(db: D1Database, userId: string, id: string): Promise<boolean> {
  const r = await db
    .prepare('DELETE FROM categories WHERE id = ? AND user_id = ?')
    .bind(id, userId)
    .run();
  return r.meta.changes > 0;
}
