import { describe, expect, it } from 'vitest';

import { compressForStorage, MAX_EDGE, prepareForExtract, type ImageCodec } from '../../src/client/lib/prepare-images';

function fakeCodec(sizes: { width: number; height: number }[]) {
  const calls: { width: number; height: number }[] = [];
  const files = sizes.map((_, i) => new Blob([`img${i}`]));
  const bySize = new Map(files.map((f, i) => [f, sizes[i]]));
  const codec: ImageCodec = {
    size: async (f) => bySize.get(f)!,
    render: async (_f, _crop, width, height) => {
      calls.push({ width, height });
      return new Blob(['out']);
    },
  };
  return { files, codec, calls };
}

describe('prepareForExtract', () => {
  it('splits a long screenshot into tiles, none longer than MAX_EDGE', async () => {
    const { files, codec, calls } = fakeCodec([{ width: 1080, height: 6000 }]);
    const out = await prepareForExtract(files, codec);
    expect(out.length).toBeGreaterThan(1);
    expect(out.every((p) => p.mediaType === 'image/jpeg' && p.data.length > 0)).toBe(true);
    expect(calls.length).toBe(out.length);
    for (const c of calls) expect(Math.max(c.width, c.height)).toBeLessThanOrEqual(MAX_EDGE);
  });

  it('refuses too many tiles before encoding anything', async () => {
    const { files, codec, calls } = fakeCodec(Array.from({ length: 25 }, () => ({ width: 1080, height: 1920 })));
    await expect(prepareForExtract(files, codec)).rejects.toThrow('too_many_images');
    expect(calls).toHaveLength(0);
  });

  it('passes image_too_long through and never upscales', async () => {
    const tall = fakeCodec([{ width: 100, height: 100_000 }]);
    await expect(prepareForExtract(tall.files, tall.codec)).rejects.toThrow('image_too_long');
    const small = fakeCodec([{ width: 800, height: 600 }]);
    await prepareForExtract(small.files, small.codec);
    expect(small.calls[0]).toEqual({ width: 800, height: 600 });
  });
});

describe('compressForStorage', () => {
  it('shrinks a 4000x3000 photo to 1600x1200', async () => {
    const { files, codec, calls } = fakeCodec([{ width: 4000, height: 3000 }]);
    await compressForStorage(files[0], 'photo', codec);
    expect(calls[0]).toEqual({ width: 1600, height: 1200 });
  });

  it('shrinks a 1440x5000 screenshot to width 1080 keeping its aspect ratio', async () => {
    const { files, codec, calls } = fakeCodec([{ width: 1440, height: 5000 }]);
    await compressForStorage(files[0], 'source', codec);
    expect(calls[0]).toEqual({ width: 1080, height: 3750 });
  });

  it('keeps already small images as they are', async () => {
    const { files, codec, calls } = fakeCodec([{ width: 500, height: 400 }]);
    await compressForStorage(files[0], 'photo', codec);
    await compressForStorage(files[0], 'source', codec);
    expect(calls).toEqual([
      { width: 500, height: 400 },
      { width: 500, height: 400 },
    ]);
  });
});
