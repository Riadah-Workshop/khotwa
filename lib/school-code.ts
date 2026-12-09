// The code a new school gets when the system administrator does not type one.
//
// It looks like KH-7Q4MX: a fixed prefix and five characters from an alphabet without the look-alikes
// (no I, L, O, 0 or 1), so it can be read out over the phone or typed from a printout. The code is only a
// label and the word typed to confirm a deletion or a restore: it opens nothing, so it needs to be unique and
// easy to read, not secret. The database holds the real guarantee (the column is UNIQUE).
export const SCHOOL_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const SCHOOL_CODE_PREFIX = 'KH-';
export const SCHOOL_CODE_LENGTH = 5;

/** One random code. Rejection sampling keeps every character equally likely (no modulo bias). */
export function randomSchoolCode(fill: (bytes: Uint8Array) => Uint8Array = bytes => crypto.getRandomValues(bytes)): string {
  const limit = 256 - (256 % SCHOOL_CODE_ALPHABET.length);
  let code = '';
  while (code.length < SCHOOL_CODE_LENGTH) {
    for (const byte of fill(new Uint8Array(16))) {
      if (byte < limit && code.length < SCHOOL_CODE_LENGTH) code += SCHOOL_CODE_ALPHABET[byte % SCHOOL_CODE_ALPHABET.length];
    }
  }
  return SCHOOL_CODE_PREFIX + code;
}

/** A code no school has yet. `taken` answers whether a code is already used. */
export async function newSchoolCode(
  taken: (code: string) => Promise<boolean>,
  make: () => string = randomSchoolCode,
  tries = 20,
): Promise<string> {
  for (let i = 0; i < tries; i++) {
    const code = make();
    if (!(await taken(code))) return code;
  }
  throw new Error('Could not find a free school code');
}
