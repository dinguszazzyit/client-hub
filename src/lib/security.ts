import { timingSafeEqual } from "crypto";

export function bearerMatches(header: string | null, secret: string | undefined) {
  if (!secret || !header) return false;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return false;
  const presented = Buffer.from(match[1]);
  const expected = Buffer.from(secret);
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}
