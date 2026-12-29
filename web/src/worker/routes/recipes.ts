import { IngredientGroupSchema } from '@recipes/core';
import type { Context, Hono } from 'hono';
import { z } from 'zod';

import type { ImagePayload, WebRecipe } from '../../shared/api-types';
import { SERVINGS_UNITS } from '../../shared/servings';
import type { AppEnv } from '../env';
import { apiError } from '../http';
import {
  ALLOWED_IMAGE_TYPES,
  deleteImages,
  downloadRemoteImage,
  MAX_IMAGE_BYTES,
  putImage,
} from '../images';
import { requireApproved } from '../middleware';
import {
  deleteRecipe,
  getRecipe,
  insertRecipe,
  listRecipes,
  ownedCategoryIds,
  updateRecipe,
} from '../recipes-repo';

const MAX_IMAGES_PER_REQUEST = 21;

const minutes = z.number().int().min(0).nullable();
const httpUrl = z
  .string()
  .max(2000)
  .refine((v) => {
    try {
      const p = new URL(v).protocol;
      return p === 'http:' || p === 'https:';
    } catch {
      return false;
    }
  });

const ImagePayloadSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('stored'), id: z.string().min(1) }),
  z.object({ kind: z.literal('upload'), field: z.string().min(1) }),
  z.object({ kind: z.literal('remote'), url: z.string().min(1).max(2048) }),
]);

const BoundedIngredientGroupSchema = z.object({
  name: z.string().max(500).nullable(),
  items: z
    .array(
      IngredientGroupSchema.shape.items.element.extend({
        name: z.string().max(500),
        note: z.string().max(500).nullable(),
      }),
    )
    .max(200),
});

const RecipePayloadSchema = z.object({
  title: z.string().trim().min(1).max(200),
  servings: minutes,
  // Optional: a page opened before this field existed does not send it.
  servingsUnit: z.enum(SERVINGS_UNITS).nullable().default(null),
  prepMinutes: minutes,
  cookMinutes: minutes,
  totalMinutes: minutes,
  ingredientGroups: z.array(BoundedIngredientGroupSchema).max(50),
  steps: z.array(z.string().max(5000)).max(200),
  categoryIds: z.array(z.string().max(100)).max(50),
  notes: z.string().max(100_000).nullable(),
  photo: ImagePayloadSchema.nullable(),
  sourceImages: z.array(ImagePayloadSchema),
  sourceUrl: httpUrl.nullable(),
  sourceText: z.string().max(100_000).nullable(),
});
type ParsedPayload = z.infer<typeof RecipePayloadSchema>;

type Pending = { bytes: ArrayBuffer; contentType: string } | { storedId: string } | null;
type Failure = { code: 'bad_request' | 'image_too_large' };

/** Validates and loads one payload without writing anything. null result = drop (failed remote). */
async function prepareImage(
  c: Context<AppEnv>,
  form: FormData,
  p: ImagePayload,
  allowedStored: ReadonlySet<string>,
  referer: string | null,
): Promise<Pending | Failure> {
  if (p.kind === 'stored') {
    return allowedStored.has(p.id) ? { storedId: p.id } : { code: 'bad_request' };
  }
  if (p.kind === 'remote') {
    return downloadRemoteImage(c.get('deps').fetch, p.url, undefined, referer);
  }
  const file = form.get(p.field);
  if (!(file instanceof Blob)) return { code: 'bad_request' };
  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) return { code: 'bad_request' };
  if (file.size > MAX_IMAGE_BYTES) return { code: 'image_too_large' };
  return { bytes: await file.arrayBuffer(), contentType: file.type };
}

const isFailure = (v: Pending | Failure): v is Failure => v !== null && 'code' in v;

type Resolved = { photo: string | null; sourceImages: string[]; written: string[] };

/**
 * Validates every image first (no writes), then writes new ones to KV.
 * Returns a Failure for the first invalid image.
 */
async function resolveImages(
  c: Context<AppEnv>,
  form: FormData,
  payload: ParsedPayload,
  allowedStored: ReadonlySet<string>,
): Promise<Resolved | Failure> {
  const slots = [payload.photo, ...payload.sourceImages];
  if (slots.filter((s) => s !== null).length > MAX_IMAGES_PER_REQUEST) return { code: 'bad_request' };

  const prepared: Pending[] = [];
  for (const slot of slots) {
    if (slot === null) {
      prepared.push(null);
      continue;
    }
    const r = await prepareImage(c, form, slot, allowedStored, payload.sourceUrl);
    if (isFailure(r)) return r;
    prepared.push(r);
  }

  const userId = c.get('user').id;
  const written: string[] = [];
  const ids: (string | null)[] = [];
  try {
    for (const p of prepared) {
      if (p === null) ids.push(null);
      else if ('storedId' in p) ids.push(p.storedId);
      else {
        const id = await putImage(c.env.IMAGES, userId, p.bytes, p.contentType);
        written.push(id);
        ids.push(id);
      }
    }
  } catch (err) {
    await deleteImages(c.env.IMAGES, userId, written).catch(() => undefined);
    throw err;
  }
  return {
    photo: ids[0] ?? null,
    sourceImages: ids.slice(1).filter((id): id is string => id !== null),
    written,
  };
}

async function readPayload(
  c: Context<AppEnv>,
): Promise<{ form: FormData; payload: ParsedPayload } | null> {
  const form = await c.req.formData().catch(() => null);
  if (!form) return null;
  const raw = form.get('recipe');
  if (typeof raw !== 'string') return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = RecipePayloadSchema.safeParse(json);
  return parsed.success ? { form, payload: parsed.data } : null;
}

function buildRecipe(
  id: string,
  payload: ParsedPayload,
  images: Resolved,
  createdAt: string,
  updatedAt: string,
): WebRecipe {
  const { photo: _photo, sourceImages: _sources, ...rest } = payload;
  return { ...rest, id, photo: images.photo, sourceImages: images.sourceImages, createdAt, updatedAt };
}

/** Post-commit cleanup must never turn a committed write into an error. */
async function cleanupImages(c: Context<AppEnv>, ids: string[]): Promise<void> {
  try {
    await deleteImages(c.env.IMAGES, c.get('user').id, ids);
  } catch (err) {
    console.error(err);
  }
}

const imageIds = (r: WebRecipe) => [...(r.photo ? [r.photo] : []), ...r.sourceImages];

export function registerRecipeRoutes(app: Hono<AppEnv>): void {
  app.get('/api/recipes', requireApproved, async (c) =>
    c.json(await listRecipes(c.env.DB, c.get('user').id)),
  );

  app.get('/api/recipes/:id', requireApproved, async (c) => {
    const recipe = await getRecipe(c.env.DB, c.get('user').id, c.req.param('id'));
    return recipe ? c.json(recipe) : apiError(c, 'not_found', 404);
  });

  app.post('/api/recipes', requireApproved, async (c) => {
    const userId = c.get('user').id;
    const input = await readPayload(c);
    if (!input) return apiError(c, 'bad_request', 400);
    input.payload.categoryIds = await ownedCategoryIds(c.env.DB, userId, input.payload.categoryIds);
    const images = await resolveImages(c, input.form, input.payload, new Set());
    if ('code' in images) return apiError(c, images.code, 400);

    const now = c.get('deps').now().toISOString();
    const recipe = buildRecipe(crypto.randomUUID(), input.payload, images, now, now);
    try {
      return c.json(await insertRecipe(c.env.DB, userId, recipe), 201);
    } catch (err) {
      await deleteImages(c.env.IMAGES, userId, images.written).catch(() => undefined);
      throw err;
    }
  });

  app.put('/api/recipes/:id', requireApproved, async (c) => {
    const userId = c.get('user').id;
    const old = await getRecipe(c.env.DB, userId, c.req.param('id'));
    if (!old) return apiError(c, 'not_found', 404);
    const input = await readPayload(c);
    if (!input) return apiError(c, 'bad_request', 400);
    input.payload.categoryIds = await ownedCategoryIds(c.env.DB, userId, input.payload.categoryIds);
    const images = await resolveImages(c, input.form, input.payload, new Set(imageIds(old)));
    if ('code' in images) return apiError(c, images.code, 400);

    const recipe = buildRecipe(
      old.id,
      input.payload,
      images,
      old.createdAt,
      c.get('deps').now().toISOString(),
    );
    let saved: WebRecipe | null;
    try {
      saved = await updateRecipe(c.env.DB, userId, recipe);
    } catch (err) {
      await deleteImages(c.env.IMAGES, userId, images.written).catch(() => undefined);
      throw err;
    }
    if (!saved) {
      await deleteImages(c.env.IMAGES, userId, images.written).catch(() => undefined);
      return apiError(c, 'not_found', 404);
    }
    const kept = new Set(imageIds(saved));
    await cleanupImages(c, imageIds(old).filter((id) => !kept.has(id)));
    return c.json(saved);
  });

  app.delete('/api/recipes/:id', requireApproved, async (c) => {
    const userId = c.get('user').id;
    const removed = await deleteRecipe(c.env.DB, userId, c.req.param('id'));
    if (!removed) return apiError(c, 'not_found', 404);
    await cleanupImages(c, imageIds(removed));
    return c.body(null, 204);
  });
}
