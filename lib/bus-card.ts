// The signed codes of the school bus system: a child's card, the sticker behind a bus, and a fixed reader's key (docs/SCHOOL-BUS.md).
//
// A code is text in a QR. It carries ids and a number, never a name or a phone number, and ends with a signature made with the platform's session key,
// so a code that was made up (or copied from another school) is refused without asking the database. The number in a card makes it replaceable: a
// lost card is answered with a new number and the old code stops working (lib/bus-data.ts). The prefixes differ from the cafeteria's cards (f1, f2), so
// a code for one use can never be read as the other.
//
// No database and no platform imports, so the scripts can load this file on its own; the key is passed in.
import {base64Url, equalSecret, hex} from './crypto-utils.ts';

const encoder = new TextEncoder();
const SIGNATURE_LENGTH = 32;
const MAX_CODE = 300;
const SCHOOL = /^(default|[a-f0-9]{12})$/;
const ID = /^[\w-]{1,120}$/;

async function sign(secret: string, message: string): Promise<string> {
  if (secret.length < 32) throw new Error('Session key not configured');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  return base64Url(new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))).slice(0, SIGNATURE_LENGTH);
}

export const newNonce = (): string => hex(crypto.getRandomValues(new Uint8Array(16)));

/** The code printed on a child's card: school, child, the card's number. */
export async function cardCode(secret: string, schoolId: string, studentId: string, nonce: string): Promise<string> {
  const message = `KB1.${schoolId}.${studentId}.${nonce}`;
  return `${message}.${await sign(secret, message)}`;
}

/** The code of the sticker behind a bus: school, bus, the sticker's version. */
export async function tagCode(secret: string, schoolId: string, busId: string, version: number): Promise<string> {
  const message = `KR1.${schoolId}.${busId}.${version}`;
  return `${message}.${await sign(secret, message)}`;
}

export type ReadCode = {type: 'card'; schoolId: string; studentId: string; nonce: string} | {type: 'tag'; schoolId: string; busId: string; version: number};

/** What a scanned text says, when its signature is ours; null for anything else (another kind of code, a copy that was changed, a guess). */
export async function readCode(secret: string, text: unknown): Promise<ReadCode | null> {
  if (typeof text !== 'string' || text.length > MAX_CODE) return null;
  const pieces = text.trim().split('.');
  if (pieces.length !== 5) return null;
  const [prefix, schoolId, id, third, signature] = pieces;
  if (!SCHOOL.test(schoolId) || !ID.test(id)) return null;
  const message = pieces.slice(0, 4).join('.');
  if (!equalSecret(signature, await sign(secret, message))) return null;
  if (prefix === 'KB1' && /^[a-f0-9]{32}$/.test(third)) return {type: 'card', schoolId, studentId: id, nonce: third};
  if (prefix === 'KR1' && /^[0-9]{1,6}$/.test(third)) return {type: 'tag', schoolId, busId: id, version: Number(third)};
  return null;
}

// ---- a fixed reader's key ---------------------------------------------------------------------------------------------------------------

/** A device key is «KD1.<device id>.<secret>». The secret is shown once, when the device is added; only its hash is kept. */
export async function newDeviceKey(deviceId: string): Promise<{key: string; secretHash: string}> {
  const secret = hex(crypto.getRandomValues(new Uint8Array(24)));
  return {key: `KD1.${deviceId}.${secret}`, secretHash: await secretHash(secret)};
}
export async function secretHash(secret: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(secret))));
}
export function readDeviceKey(text: unknown): {deviceId: string; secret: string} | null {
  if (typeof text !== 'string' || text.length > 120) return null;
  const pieces = text.trim().split('.');
  if (pieces.length !== 3 || pieces[0] !== 'KD1' || !/^[0-9a-f-]{36}$/.test(pieces[1]) || !/^[a-f0-9]{48}$/.test(pieces[2])) return null;
  return {deviceId: pieces[1], secret: pieces[2]};
}
