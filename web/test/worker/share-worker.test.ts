import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Runs public/sw.js with a fake service worker scope and returns its fetch handler. */
function loadWorker() {
  const stores = new Map<string, Map<string, Response>>();
  const caches = {
    delete: async (n: string) => stores.delete(n),
    open: async (n: string) => {
      const store = stores.get(n) ?? new Map<string, Response>();
      stores.set(n, store);
      return { put: async (k: string, r: Response) => void store.set(k, r) };
    },
  };
  const handlers: Record<string, (e: unknown) => void> = {};
  const self = {
    location: { origin: 'https://recepty.test' },
    addEventListener: (type: string, h: (e: unknown) => void) => void (handlers[type] = h),
  };
  const code = readFileSync(join(__dirname, '..', '..', 'public', 'sw.js'), 'utf8');
  new Function('self', 'caches', code)(self, caches);
  const send = async (request: Request): Promise<Response | undefined> => {
    let answer: Promise<Response> | undefined;
    handlers.fetch!({ request, respondWith: (r: Promise<Response>) => void (answer = r) });
    return answer;
  };
  return { send, stores };
}

function share(...files: File[]): Request {
  const body = new FormData();
  for (const f of files) body.append('obrazky', f);
  return new Request('https://recepty.test/zdielat', { method: 'POST', body });
}

const image = (name: string, data = 'x') => new File([data], name, { type: 'image/png' });

afterEach(() => vi.restoreAllMocks());

describe('share service worker', () => {
  it('stores shared images and opens the share page', async () => {
    const { send, stores } = loadWorker();
    const res = await send(share(image('koláč.png', 'aa'), image('b.png', 'bb')));
    expect(res!.status).toBe(303);
    expect(res!.headers.get('Location')).toBe('https://recepty.test/zdielane');
    const saved = [...stores.get('zdielane-obrazky')!.values()];
    expect(saved).toHaveLength(2);
    expect(saved[0]!.headers.get('Content-Type')).toBe('image/png');
    expect(decodeURIComponent(saved[0]!.headers.get('X-File-Name')!)).toBe('koláč.png');
    expect(await saved[1]!.text()).toBe('bb');
  });

  it('replaces an unfinished earlier share', async () => {
    const { send, stores } = loadWorker();
    await send(share(image('a.png'), image('b.png')));
    await send(share(image('c.png')));
    expect(stores.get('zdielane-obrazky')!.size).toBe(1);
  });

  it('still opens the share page when the upload cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { send, stores } = loadWorker();
    const res = await send(new Request('https://recepty.test/zdielat', { method: 'POST', body: 'nonsense' }));
    expect(res!.status).toBe(303);
    expect(stores.get('zdielane-obrazky')?.size ?? 0).toBe(0);
  });

  it('leaves every other request alone', async () => {
    const { send } = loadWorker();
    expect(await send(new Request('https://recepty.test/'))).toBeUndefined();
    expect(await send(new Request('https://recepty.test/zdielat'))).toBeUndefined();
    expect(await send(new Request('https://recepty.test/api/recipes', { method: 'POST', body: '{}' }))).toBeUndefined();
  });

  it('is announced in the manifest under the same path and field', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '..', '..', 'public', 'manifest.webmanifest'), 'utf8'));
    expect(manifest.share_target).toMatchObject({
      action: '/zdielat',
      method: 'POST',
      enctype: 'multipart/form-data',
      params: { files: [{ name: 'obrazky', accept: ['image/*'] }] },
    });
  });
});
