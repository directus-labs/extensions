import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { promisify } from 'node:util';

// `promisify` picks the overload without options, so the signature is restated here.
const scryptAsync = promisify(scrypt) as (
	password: string,
	salt: Buffer,
	keylen: number,
	options: ScryptOptions,
) => Promise<Buffer>;

const COST = 16384;
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const KEY_LENGTH = 64;
const MAX_MEM = 256 * 1024 * 1024;

export const HASH_PREFIX = 'scrypt$';

/**
 * Hash a share password with scrypt from Node's standard library.
 *
 * Directus' own `hash` field special uses argon2, which is a native module we'd have to ship and
 * build per platform. scrypt is in core Node, so the extension stays dependency-free and installs
 * anywhere Directus runs.
 */
export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);

	const derived = await scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, {
		N: COST,
		r: BLOCK_SIZE,
		p: PARALLELISM,
		maxmem: MAX_MEM,
	});

	return [
		'scrypt',
		COST,
		BLOCK_SIZE,
		PARALLELISM,
		salt.toString('base64url'),
		derived.toString('base64url'),
	].join('$');
}

export function isHashed(value: string): boolean {
	return value.startsWith(HASH_PREFIX);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split('$');

	if (parts.length !== 6 || parts[0] !== 'scrypt') return false;

	const cost = Number(parts[1]);
	const blockSize = Number(parts[2]);
	const parallelism = Number(parts[3]);

	if (!Number.isInteger(cost) || !Number.isInteger(blockSize) || !Number.isInteger(parallelism)) {
		return false;
	}

	let salt: Buffer;
	let expected: Buffer;

	try {
		salt = Buffer.from(parts[4]!, 'base64url');
		expected = Buffer.from(parts[5]!, 'base64url');
	} catch {
		return false;
	}

	if (salt.length === 0 || expected.length === 0) return false;

	let actual: Buffer;

	try {
		actual = await scryptAsync(password.normalize('NFKC'), salt, expected.length, {
			N: cost,
			r: blockSize,
			p: parallelism,
			maxmem: MAX_MEM,
		});
	} catch {
		return false;
	}

	return actual.length === expected.length && timingSafeEqual(actual, expected);
}
