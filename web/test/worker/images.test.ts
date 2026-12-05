import { describe, expect, it } from 'vitest';

import { deleteImages, getImage, imageExists, putImage } from '../../src/worker/images';
import { makeEnv } from './fakes';

describe('images (KV)', () => {
  it('stores under the user prefix with content type metadata', async () => {
    const { env, kv } = makeEnv();
    const data = new Uint8Array([1, 2, 3]).buffer;
    const id = await putImage(env.IMAGES, 'u1', data, 'image/png');
    expect([...kv.store.keys()]).toEqual([`img:u1:${id}`]);
    expect(await imageExists(env.IMAGES, 'u1', id)).toBe(true);
    expect(await imageExists(env.IMAGES, 'u2', id)).toBe(false);
    const got = await getImage(env.IMAGES, 'u1', id);
    expect(got?.contentType).toBe('image/png');
    expect(new Uint8Array(got!.body)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await getImage(env.IMAGES, 'u2', id)).toBeNull();
  });

  it('deletes images', async () => {
    const { env, kv } = makeEnv();
    const a = await putImage(env.IMAGES, 'u1', new ArrayBuffer(1), 'image/png');
    const b = await putImage(env.IMAGES, 'u1', new ArrayBuffer(1), 'image/png');
    await deleteImages(env.IMAGES, 'u1', [a, b]);
    expect(kv.store.size).toBe(0);
    expect(kv.deleteCount).toBe(2);
  });
});
