import { randomBytes } from 'node:crypto';
import { SLUG_MAX_LENGTH } from '../schemas/common.js';

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** ULID: 48 bits of time, then 80 random bits, in Crockford base32. Sorts by creation time. */
export function ulid(date: Date, random: Uint8Array = randomBytes(10)): string {
  let value = BigInt(date.getTime());
  for (const byte of random) value = (value << 8n) | BigInt(byte);
  let text = '';
  for (let i = 0; i < 26; i++) {
    text = CROCKFORD[Number(value & 31n)] + text;
    value >>= 5n;
  }
  return text;
}

export const newTopicId = (date: Date) => `tp_${ulid(date)}`;

/** Lowercase kebab-case, at most 80 characters, cut at a word boundary. May be empty. */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length <= SLUG_MAX_LENGTH) return slug;
  const cut = slug.slice(0, SLUG_MAX_LENGTH + 1);
  const boundary = cut.lastIndexOf('-');
  return boundary > 0 ? cut.slice(0, boundary) : slug.slice(0, SLUG_MAX_LENGTH);
}
