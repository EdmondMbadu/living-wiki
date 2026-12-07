import { sponsorBannerFileError, SPONSOR_BANNER_MAX_BYTES } from '../../functions/src/talking-card-sponsorship';

type HeicConverter = (blob: Blob) => Promise<Blob>;
async function convertHeic(blob: Blob): Promise<Blob> {
  const { default: convert } = await import('heic2any');
  const result = await convert({ blob, toType: 'image/png' });
  const first = Array.isArray(result) ? result[0] : result;
  if (!first?.size) throw new Error('The image could not be decoded.');
  return first;
}

/** BMP/ICO use browser decoders; HEIC additionally uses the existing on-demand HEIF decoder. */
export async function prepareSponsorBannerFile(file: File, heicConverter: HeicConverter = convertHeic): Promise<Blob> {
  const validationError = sponsorBannerFileError(file);
  if (validationError) throw new Error(validationError);
  const heic = /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf](?:-sequence)?$/i.test(file.type);
  const browserDecoded = heic || /\.(bmp|ico)$/i.test(file.name) || /^image\/(?:bmp|x-bmp|x-ms-bmp|x-icon|vnd\.microsoft\.icon)$/i.test(file.type);
  if (!browserDecoded) return file;
  let bitmap: ImageBitmap;
  try {
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (error) {
      if (!heic) throw error;
      bitmap = await createImageBitmap(await heicConverter(file), { imageOrientation: 'from-image' });
    }
    try {
      if (bitmap.width * bitmap.height > 64_000_000) throw new Error('Image dimensions are too large.');
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d', { alpha: true });
      if (!context) throw new Error('Image processing is unavailable.');
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const encode = (type: string, quality?: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
      let output = await encode('image/png');
      if (output && output.size > SPONSOR_BANNER_MAX_BYTES) output = await encode('image/webp', 0.9);
      if (!output?.size || output.size > SPONSOR_BANNER_MAX_BYTES) throw new Error('Image is too large.');
      return output;
    } finally { bitmap.close(); }
  } catch {
    throw new Error('This image could not be prepared. Choose a different image.');
  }
}
