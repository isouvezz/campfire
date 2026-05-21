import { timingSafeEqual } from 'node:crypto';

export function verifyBearer(headerValue, expectedSecret) {
  if (!expectedSecret) return false;
  if (typeof headerValue !== 'string') return false;
  const prefix = 'Bearer ';
  if (!headerValue.startsWith(prefix)) return false;
  const token = headerValue.slice(prefix.length);
  if (token.length !== expectedSecret.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expectedSecret));
}
