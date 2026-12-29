import type { WebRecipe } from '../shared/api-types';
import { toServingsUnit } from '../shared/servings';

type Row = {
  id: string;
  title: string;
  servings: number | null;
  servings_unit: string | null;
  prep_minutes: number | null;
  cook_minutes: number | null;
  total_minutes: number | null;
  ingredient_groups: string;
  steps: string;
  notes: string | null;
  photo: string | null;
  source_images: string;
  source_url: string | null;
  source_text: string | null;
  created_at: string;
  updated_at: string;
};

const COLUMNS = `id, title, servings, servings_unit, prep_minutes, cook_minutes, total_minutes, ingredient_groups,
  steps, notes, photo, source_images, source_url, source_text, created_at, updated_at`;

async function categoryMap(
  db: D1Database,
  userId: string,
  recipeId?: string,
): Promise<Map<string, string[]>> {
  const sql = `SELECT rc.recipe_id AS recipeId, rc.category_id AS categoryId
    FROM recipe_categories rc
    JOIN recipes r ON r.id = rc.recipe_id
    JOIN categories c ON c.id = rc.category_id
    WHERE r.user_id = ?${recipeId ? ' AND r.id = ?' : ''}
    ORDER BY c.sort_order, c.id`;
  const stmt = db.prepare(sql);
  const { results } = await (recipeId ? stmt.bind(userId, recipeId) : stmt.bind(userId)).all<{
    recipeId: string;
    categoryId: string;
  }>();
  const map = new Map<string, string[]>();
  for (const r of results) map.set(r.recipeId, [...(map.get(r.recipeId) ?? []), r.categoryId]);
  return map;
}

function toRecipe(row: Row, categoryIds: string[]): WebRecipe {
  return {
    id: row.id,
    title: row.title,
    servings: row.servings,
    servingsUnit: toServingsUnit(row.servings_unit),
    prepMinutes: row.prep_minutes,
    cookMinutes: row.cook_minutes,
    totalMinutes: row.total_minutes,
    ingredientGroups: JSON.parse(row.ingredient_groups),
    steps: JSON.parse(row.steps),
    categoryIds,
    notes: row.notes,
    photo: row.photo,
    sourceImages: JSON.parse(row.source_images),
    sourceUrl: row.source_url,
    sourceText: row.source_text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRecipes(db: D1Database, userId: string): Promise<WebRecipe[]> {
  const { results } = await db
    .prepare(`SELECT ${COLUMNS} FROM recipes WHERE user_id = ? ORDER BY created_at DESC, id`)
    .bind(userId)
    .all<Row>();
  const cats = await categoryMap(db, userId);
  return results.map((row) => toRecipe(row, cats.get(row.id) ?? []));
}

export async function getRecipe(db: D1Database, userId: string, id: string): Promise<WebRecipe | null> {
  const row = await db
    .prepare(`SELECT ${COLUMNS} FROM recipes WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<Row>();
  if (!row) return null;
  const cats = await categoryMap(db, userId, id);
  return toRecipe(row, cats.get(id) ?? []);
}

/** Keeps only the user's own category ids, in the given order, without duplicates. */
export async function ownedCategoryIds(db: D1Database, userId: string, ids: string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  const marks = unique.map(() => '?').join(',');
  const { results } = await db
    .prepare(`SELECT id FROM categories WHERE user_id = ? AND id IN (${marks})`)
    .bind(userId, ...unique)
    .all<{ id: string }>();
  const owned = new Set(results.map((r) => r.id));
  return unique.filter((id) => owned.has(id));
}

/** Inserts the recipe; categoryIds not owned by the user are dropped. Returns the stored recipe. */
export async function insertRecipe(db: D1Database, userId: string, r: WebRecipe): Promise<WebRecipe> {
  const categoryIds = await ownedCategoryIds(db, userId, r.categoryIds);
  await db.batch([
    db
      .prepare(
        `INSERT INTO recipes (id, user_id, title, servings, servings_unit, prep_minutes, cook_minutes, total_minutes,
          ingredient_groups, steps, notes, photo, source_images, source_url, source_text, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        r.id, userId, r.title, r.servings, r.servingsUnit, r.prepMinutes, r.cookMinutes, r.totalMinutes,
        JSON.stringify(r.ingredientGroups), JSON.stringify(r.steps), r.notes, r.photo,
        JSON.stringify(r.sourceImages), r.sourceUrl, r.sourceText, r.createdAt, r.updatedAt,
      ),
    ...categoryIds.map((cid) =>
      db
        .prepare('INSERT INTO recipe_categories (recipe_id, category_id) VALUES (?, ?)')
        .bind(r.id, cid),
    ),
  ]);
  return { ...r, categoryIds };
}

/** Returns null when the recipe does not exist for this user. createdAt is never changed. */
export async function updateRecipe(db: D1Database, userId: string, r: WebRecipe): Promise<WebRecipe | null> {
  const categoryIds = await ownedCategoryIds(db, userId, r.categoryIds);
  const results = await db.batch([
    db
      .prepare(
        `UPDATE recipes SET title = ?, servings = ?, servings_unit = ?, prep_minutes = ?, cook_minutes = ?, total_minutes = ?,
          ingredient_groups = ?, steps = ?, notes = ?, photo = ?, source_images = ?, source_url = ?,
          source_text = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      )
      .bind(
        r.title, r.servings, r.servingsUnit, r.prepMinutes, r.cookMinutes, r.totalMinutes,
        JSON.stringify(r.ingredientGroups), JSON.stringify(r.steps), r.notes, r.photo,
        JSON.stringify(r.sourceImages), r.sourceUrl, r.sourceText, r.updatedAt, r.id, userId,
      ),
    db
      .prepare(
        'DELETE FROM recipe_categories WHERE recipe_id IN (SELECT id FROM recipes WHERE id = ? AND user_id = ?)',
      )
      .bind(r.id, userId),
    ...categoryIds.map((cid) =>
      db
        .prepare(
          'INSERT INTO recipe_categories (recipe_id, category_id) SELECT id, ? FROM recipes WHERE id = ? AND user_id = ?',
        )
        .bind(cid, r.id, userId),
    ),
  ]);
  if (results[0]!.meta.changes === 0) return null;
  return { ...r, categoryIds };
}

/** Deletes the recipe and returns it (so the caller can remove its images), or null. */
export async function deleteRecipe(db: D1Database, userId: string, id: string): Promise<WebRecipe | null> {
  const existing = await getRecipe(db, userId, id);
  if (!existing) return null;
  await db.prepare('DELETE FROM recipes WHERE id = ? AND user_id = ?').bind(id, userId).run();
  return existing;
}
