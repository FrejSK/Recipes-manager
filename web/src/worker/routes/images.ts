import type { Hono } from 'hono';

import type { AppEnv } from '../env';
import { apiError } from '../http';
import { getImage } from '../images';
import { requireApproved } from '../middleware';

export function registerImageRoutes(app: Hono<AppEnv>): void {
  app.get('/api/images/:id', requireApproved, async (c) => {
    const image = await getImage(c.env.IMAGES, c.get('user').id, c.req.param('id'));
    if (!image) return apiError(c, 'not_found', 404);
    return c.body(image.body, 200, {
      'Content-Type': image.contentType,
      'Cache-Control': 'private, max-age=31536000, immutable',
    });
  });
}
