import { createHash, timingSafeEqual } from 'node:crypto';
import type { AuthInfo } from '@modelcontextprotocol/server';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Checks an `Authorization: Bearer <token>` header against the configured token.
 * Both sides are hashed to fixed-length digests and compared in constant time, so response
 * timing reveals neither how much of a guess was right nor how long the real token is.
 */
export function authenticate(
  header: string | undefined,
  expectedToken: string,
): AuthInfo | undefined {
  const token = /^Bearer\s+(\S+)$/i.exec(header ?? '')?.[1];
  if (token === undefined) return undefined;
  if (!timingSafeEqual(digest(token), digest(expectedToken))) return undefined;
  return { token, clientId: 'static-token', scopes: [] };
}
