import { Hono } from 'hono';

import type { AppDeps, AppEnv } from './env';
import { createGeminiAI, DEFAULT_MODEL } from './extract/ai';
import { extract } from './extract/extract';
import { fetchPage } from './extract/fetch-page';
import { apiError } from './http';
import { csrf, loadSession } from './middleware';
import { registerAccountRoutes } from './routes/account';
import { registerAdminRoutes } from './routes/admin';
import { registerAuthRoutes } from './routes/auth';
import { registerCategoryRoutes } from './routes/categories';
import { registerExtractRoutes } from './routes/extract';
import { registerGoogleRoutes } from './routes/google';
import { registerImageRoutes } from './routes/images';
import { registerRecipeRoutes } from './routes/recipes';

export function createApp(
  overrides: Partial<AppDeps> = {},
  register?: (app: Hono<AppEnv>) => void,
): Hono<AppEnv> {
  const deps: AppDeps = {
    now: () => new Date(),
    fetch: (...args) => fetch(...args),
    makeExtractor: (env) => {
      const ai = createGeminiAI(env.GEMINI_API_KEY, env.GEMINI_MODEL || DEFAULT_MODEL, undefined, {
        fallbackModel: env.GEMINI_FALLBACK_MODEL,
      });
      return (req) => extract(req, { ai, fetchPage });
    },
    ...overrides,
  };
  const app = new Hono<AppEnv>();

  app.use('*', async (c, next) => {
    c.set('deps', deps);
    await next();
  });
  app.use('/api/*', csrf);
  app.use('/api/*', loadSession);

  app.get('/api/health', (c) => c.json({ ok: true }));

  registerAuthRoutes(app);
  registerGoogleRoutes(app);
  registerAccountRoutes(app);
  registerAdminRoutes(app);
  registerCategoryRoutes(app);
  registerRecipeRoutes(app);
  registerImageRoutes(app);
  registerExtractRoutes(app);
  register?.(app);

  app.all('/api/*', (c) => apiError(c, 'not_found', 404));
  app.onError((err, c) => {
    console.error(err);
    return apiError(c, 'internal', 500);
  });

  return app;
}
