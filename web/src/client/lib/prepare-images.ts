import { MAX_EXTRACT_IMAGES, planImageTiles, type Tile } from '@recipes/core';

/** Longest edge the extraction model uses without downscaling it itself. */
export const MAX_EDGE = 1568;
/** Longest edge of a stored dish photo. */
export const PHOTO_MAX_EDGE = 1600;
/** Width of a stored source screenshot (height is not limited so text stays readable). */
export const SOURCE_MAX_WIDTH = 1080;

const JPEG_QUALITY = 0.8;

export type ImageCodec = {
  size(file: Blob): Promise<{ width: number; height: number }>;
  render(file: Blob, crop: Tile, outWidth: number, outHeight: number): Promise<Blob>;
};

export type PreparedImage = { mediaType: 'image/jpeg'; data: string };

const bitmaps = new WeakMap<Blob, Promise<ImageBitmap>>();

function decode(file: Blob): Promise<ImageBitmap> {
  let bitmap = bitmaps.get(file);
  if (!bitmap) {
    bitmap = createImageBitmap(file).catch(() => {
      bitmaps.delete(file);
      throw new Error('image_unreadable');
    });
    bitmaps.set(file, bitmap);
  }
  return bitmap;
}

export const browserCodec: ImageCodec = {
  async size(file) {
    const { width, height } = await decode(file);
    return { width, height };
  },
  async render(file, crop, outWidth, outHeight) {
    const bitmap = await decode(file);
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(outWidth, outHeight)
        : Object.assign(document.createElement('canvas'), { width: outWidth, height: outHeight });
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) throw new Error('image_unreadable');
    // JPEG has no alpha: paint white under transparent PNGs instead of getting black.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, outWidth, outHeight);
    ctx.drawImage(bitmap, crop.originX, crop.originY, crop.width, crop.height, 0, 0, outWidth, outHeight);
    if (canvas instanceof HTMLCanvasElement) {
      return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image_unreadable'))), 'image/jpeg', JPEG_QUALITY),
      );
    }
    return canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY });
  },
};

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(new Error('image_unreadable'));
    reader.readAsDataURL(blob);
  });
}

/** Output size scaled by `scale` (capped at 1: never upscales). */
function scaled(width: number, height: number, scale: number): { width: number; height: number } {
  const s = Math.min(1, scale);
  return { width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)) };
}

/**
 * Splits each image into tiles (long screenshots → several overlapping tiles), shrinks each tile so its
 * long edge is ≤ MAX_EDGE and encodes it as base64 JPEG.
 *
 * All tiles are planned first from the image sizes alone, so nothing is encoded when the request would be
 * refused anyway. Throws Error('image_too_long') from planImageTiles, or Error('too_many_images') when the
 * images together need more than MAX_EXTRACT_IMAGES tiles.
 */
export async function prepareForExtract(files: Blob[], codec: ImageCodec = browserCodec): Promise<PreparedImage[]> {
  const plans: Tile[][] = [];
  for (const file of files) {
    const { width, height } = await codec.size(file);
    plans.push(planImageTiles(width, height));
  }
  const total = plans.reduce((sum, tiles) => sum + tiles.length, 0);
  if (total > MAX_EXTRACT_IMAGES) throw new Error('too_many_images');

  const out: PreparedImage[] = [];
  for (const [i, file] of files.entries()) {
    for (const tile of plans[i]) {
      const to = scaled(tile.width, tile.height, MAX_EDGE / Math.max(tile.width, tile.height));
      const blob = await codec.render(file, tile, to.width, to.height);
      out.push({ mediaType: 'image/jpeg', data: await toBase64(blob) });
    }
  }
  return out;
}

/** Shrinks an image for upload: a dish photo to long edge ≤ 1600, a source screenshot to width ≤ 1080. */
export async function compressForStorage(
  file: Blob,
  kind: 'photo' | 'source',
  codec: ImageCodec = browserCodec,
): Promise<Blob> {
  const { width, height } = await codec.size(file);
  const scale = kind === 'photo' ? PHOTO_MAX_EDGE / Math.max(width, height) : SOURCE_MAX_WIDTH / width;
  const to = scaled(width, height, scale);
  return codec.render(file, { originX: 0, originY: 0, width, height }, to.width, to.height);
}
