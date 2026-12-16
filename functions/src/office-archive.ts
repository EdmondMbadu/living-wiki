import JSZip from 'jszip';

export async function officeArchive(buffer: Buffer): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buffer);
  const entries = Object.values(zip.files);
  const size = entries.reduce(
    (total, file) =>
      total +
      ((file as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0),
    0,
  );
  if (entries.length > 1000 || size > 25 * 1024 * 1024)
    throw new Error('The Office document expands beyond the import limit.');
  return zip;
}
