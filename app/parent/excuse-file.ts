// The attachment of an absence excuse (the picture's step 5): one PDF or JPG of at most 2 MB. A photo from a phone is usually bigger than that, so a JPG
// over the limit is shrunk here (longest side 1800 px, JPEG) before it goes up; a PDF is never touched. Nothing is sent from this file; it only prepares
// what the parent picked. The server reads the real bytes again and refuses anything else (lib/absence-notices.ts, noticeFileProblem).

export const MAX_EXCUSE_BYTES = 2 * 1024 * 1024;
export const MAX_SIDE = 1800;
export const EXCUSE_TYPES = ['application/pdf', 'image/jpeg'] as const;

export type ExcusePlan = {action: 'keep'} | {action: 'shrink'; scale: number} | {action: 'refuse'; reason: 'type' | 'size'};

/** What to do with a picked file. `type` may be empty on some pickers; the server checks the real bytes anyway. */
export function planExcuseFile(file: {type: string; size: number}, dimensions?: {width: number; height: number}): ExcusePlan {
  if (file.type && !(EXCUSE_TYPES as readonly string[]).includes(file.type)) return {action: 'refuse', reason: 'type'};
  if (file.size <= MAX_EXCUSE_BYTES) return {action: 'keep'};
  // A PDF cannot be made smaller here; a picture without readable dimensions cannot be shrunk either.
  if (file.type === 'application/pdf' || !dimensions) return {action: 'refuse', reason: 'size'};
  return {action: 'shrink', scale: Math.min(1, MAX_SIDE / Math.max(dimensions.width, dimensions.height))};
}

export type PreparedExcuse = {ok: true; file: File; shrunk: boolean} | {ok: false; reason: 'type' | 'size'};

const encode = (canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

/** Browser only. Returns the file to send (possibly smaller) or the reason it cannot be used. */
export async function prepareExcuseFile(file: File): Promise<PreparedExcuse> {
  let bitmap: ImageBitmap | null = null;
  if (file.type !== 'application/pdf' && file.size > MAX_EXCUSE_BYTES) {
    try { bitmap = await createImageBitmap(file); } catch { bitmap = null; }
  }
  const plan = planExcuseFile(file, bitmap ? {width: bitmap.width, height: bitmap.height} : undefined);
  if (plan.action === 'refuse') { bitmap?.close(); return {ok: false, reason: plan.reason}; }
  if (plan.action === 'keep' || !bitmap) { bitmap?.close(); return {ok: true, file, shrunk: false}; }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * plan.scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * plan.scale));
  const context = canvas.getContext('2d');
  if (!context) { bitmap.close(); return {ok: false, reason: 'size'}; }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await encode(canvas, quality);
    if (blob && blob.size <= MAX_EXCUSE_BYTES) return {ok: true, file: new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'report'}.jpg`, {type: 'image/jpeg'}), shrunk: true};
  }
  return {ok: false, reason: 'size'};
}

/** "1.4 MB" / "820 KB". */
export function excuseSizeLabel(bytes: number): string {
  return bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;
}
