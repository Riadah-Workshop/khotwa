// What a receipt file really is, from its first bytes (never from its name or the type the browser claims).
// Only the formats a bank screenshot or statement comes in are accepted.
export type ReceiptType = 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';

export function sniffReceiptType(bytes: Uint8Array): ReceiptType | null {
  if (bytes.length > 8 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) return 'image/png';
  if (bytes.length > 12 && [82, 73, 70, 70].every((value, index) => bytes[index] === value) && [87, 69, 66, 80].every((value, index) => bytes[8 + index] === value)) return 'image/webp';
  if (bytes.length > 6 && bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70 && bytes[4] === 45) return 'application/pdf';
  return null;
}
