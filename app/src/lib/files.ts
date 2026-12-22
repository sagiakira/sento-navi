// アップロードするファイルの検査。ファイル名や申告の形式ではなく、中身の先頭で判断する
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const PHOTO_LIMIT = 8;

export function sniff(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf' | null {
  const starts = (sig: number[], at = 0) => sig.every((b, i) => bytes[at + i] === b);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (starts([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  return null;
}

export async function readUpload(file: Blob | null, allowPdf: boolean): Promise<{ data: ArrayBuffer; type: string } | string> {
  if (!file || !file.size) return 'ファイルを選んでください';
  if (file.size > MAX_FILE_BYTES) return 'ファイルは5MBまでです';
  const data = await file.arrayBuffer();
  const type = sniff(new Uint8Array(data.slice(0, 12)));
  if (!type || (type === 'application/pdf' && !allowPdf)) return allowPdf ? 'JPEG・PNG・WebP・PDF のファイルを選んでください' : 'JPEG・PNG・WebP の写真を選んでください';
  return { data, type };
}
