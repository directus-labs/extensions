import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Share sessions are a signed `<shareId>.<expiry>.<hmac>` string rather than a Directus JWT.
 *
 * Core shares minted a real session token with a `share` claim, which the API understood everywhere.
 * That hook no longer exists, so the token is only ever presented back to this extension and only
 * grants what this extension decides to serve: one item, one field list.
 */
export function signSession(shareId: string, secret: string, ttlMs: number): { token: string; expires: number } {
	const expires = Date.now() + ttlMs;
	const payload = `${shareId}.${expires}`;
	const signature = createHmac('sha256', secret).update(payload).digest('base64url');

	return { token: `${payload}.${signature}`, expires };
}

export function verifySession(token: string | undefined, shareId: string, secret: string): boolean {
	if (!token) return false;

	const index = token.lastIndexOf('.');
	if (index <= 0) return false;

	const payload = token.slice(0, index);
	const signature = token.slice(index + 1);

	const expected = createHmac('sha256', secret).update(payload).digest('base64url');

	const given = Buffer.from(signature);
	const want = Buffer.from(expected);

	if (given.length !== want.length || !timingSafeEqual(given, want)) return false;

	const [tokenShareId, expiresRaw] = payload.split('.');

	if (tokenShareId !== shareId) return false;

	const expires = Number(expiresRaw);

	return Number.isFinite(expires) && expires > Date.now();
}
