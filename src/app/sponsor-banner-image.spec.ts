import { prepareSponsorBannerFile } from './sponsor-banner-image';

async function pngFixture(): Promise<Blob> {
  const canvas = document.createElement('canvas'); canvas.width = 8; canvas.height = 4;
  const context = canvas.getContext('2d')!; context.fillStyle = '#00ff00'; context.fillRect(0, 0, 8, 4);
  return new Promise(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
}

describe('sponsor banner image preparation', () => {
  it('passes server-supported formats through without browser conversion', async () => {
    for (const [name, type] of [['logo.png','image/png'],['logo.jpg','image/jpeg'],['logo.webp','image/webp'],['logo.gif','image/gif'],['logo.svg','image/svg+xml'],['logo.avif','image/avif'],['logo.tiff','image/tiff']]) {
      const file = new File(['fixture'], name, { type });
      expect(await prepareSponsorBannerFile(file)).toBe(file);
    }
  });

  it('decodes a real BMP and produces a compatible image', async () => {
    const bytes = new ArrayBuffer(62), view = new DataView(bytes);
    view.setUint16(0,0x4d42,true); view.setUint32(2,62,true); view.setUint32(10,54,true);
    view.setUint32(14,40,true); view.setInt32(18,2,true); view.setInt32(22,1,true);
    view.setUint16(26,1,true); view.setUint16(28,24,true); view.setUint32(34,8,true);
    new Uint8Array(bytes,54).set([0,0,255,0,255,0,0,0]);
    const result = await prepareSponsorBannerFile(new File([bytes],'logo.bmp',{type:'image/bmp'}));
    expect(result.type).toBe('image/png');
    const image = await createImageBitmap(result); expect(image.width).toBe(2); expect(image.height).toBe(1); image.close();
  });

  it('decodes a real PNG-based ICO file', async () => {
    const png = await pngFixture(), bytes = new ArrayBuffer(22), view = new DataView(bytes);
    view.setUint16(2,1,true); view.setUint16(4,1,true); view.setUint8(6,8); view.setUint8(7,4);
    view.setUint16(10,1,true); view.setUint16(12,32,true); view.setUint32(14,png.size,true); view.setUint32(18,22,true);
    const result = await prepareSponsorBannerFile(new File([bytes,png],'logo.ico',{type:'image/x-icon'}));
    expect(result.type).toBe('image/png');
    const image = await createImageBitmap(result); expect(image.width).toBe(8); expect(image.height).toBe(4); image.close();
  });

  it('uses HEIC conversion when native browser decoding is unavailable, then prepares the first image', async () => {
    const file = new File(['heic fixture'],'photo.heic',{type:'image/heic'}), png = await pngFixture();
    const decode = window.createImageBitmap.bind(window);
    spyOn(window,'createImageBitmap').and.callFake(((source: ImageBitmapSource, options?: ImageBitmapOptions) =>
      source === file ? Promise.reject(new Error('Unsupported codec')) : decode(source,options)) as typeof createImageBitmap);
    const convert = jasmine.createSpy('convertHeic').and.resolveTo(png);
    const result = await prepareSponsorBannerFile(file,convert);
    expect(convert).toHaveBeenCalledOnceWith(file);
    const image = await decode(result); expect(image.width).toBe(8); expect(image.height).toBe(4); image.close();
  });

  it('reports unreadable images and rejects non-images before conversion', async () => {
    const convert = jasmine.createSpy('convertHeic').and.rejectWith(new Error('Corrupt HEIC'));
    await expectAsync(prepareSponsorBannerFile(new File(['broken'],'photo.heif',{type:'image/heif'}),convert)).toBeRejectedWithError('This image could not be prepared. Choose a different image.');
    await expectAsync(prepareSponsorBannerFile(new File(['pdf'],'doc.pdf',{type:'application/pdf'}))).toBeRejectedWithError(/common image format/);
  });
});
