import type { SchemaOverview } from '@directus/types';
import { describe, expect, test, vi } from 'vitest';
import { CONCEALED, SHARES_ROUTE } from '../shared/constants.js';
import { isHashed, verifyPassword } from '../shared/password.js';
import { isRouteShadowed } from './lib/detect-shadowing.js';
import { preparePayload } from './lib/prepare-payload.js';
import { assertCanShare } from './lib/validate-target.js';

describe('preparePayload — passwords', () => {
	test('hashes a new password on create', async () => {
		const payload: Record<string, any> = { password: 'letmein' };

		await preparePayload(payload, true);

		expect(isHashed(payload['password'])).toBe(true);
		expect(payload['password']).not.toBe('letmein');
		await expect(verifyPassword('letmein', payload['password'])).resolves.toBe(true);
	});

	test('hashes a changed password on update', async () => {
		const payload: Record<string, any> = { password: 'new-one' };

		await preparePayload(payload, false);

		await expect(verifyPassword('new-one', payload['password'])).resolves.toBe(true);
	});

	test('leaves the stored hash alone when an update echoes the concealed value', async () => {
		const payload: Record<string, any> = { name: 'Renamed', password: CONCEALED };

		await preparePayload(payload, false);

		expect('password' in payload).toBe(false);
		expect(payload['name']).toBe('Renamed');
	});

	test('a password that literally looks concealed is still a password on create', async () => {
		// Treating this as "unchanged" on create would publish the link with no password at all.
		const payload: Record<string, any> = { password: CONCEALED };

		await preparePayload(payload, true);

		expect(isHashed(payload['password'])).toBe(true);
		await expect(verifyPassword(CONCEALED, payload['password'])).resolves.toBe(true);
	});

	test('a value shaped like one of our hashes is still hashed on create', async () => {
		const payload: Record<string, any> = { password: 'scrypt$16384$8$1$abc$def' };

		await preparePayload(payload, true);

		await expect(verifyPassword('scrypt$16384$8$1$abc$def', payload['password'])).resolves.toBe(true);
	});

	test('clears the password when it is emptied', async () => {
		for (const value of ['', null, 42, {}]) {
			const payload: Record<string, any> = { password: value };
			await preparePayload(payload, true);
			expect(payload['password']).toBeNull();
		}
	});

	test('does not touch the password when the field is absent', async () => {
		const payload: Record<string, any> = { name: 'No password key' };

		await preparePayload(payload, false);

		expect('password' in payload).toBe(false);
	});
});

describe('preparePayload — protected columns', () => {
	test('strips times_used so a usage limit cannot be reset through the API', async () => {
		const payload: Record<string, any> = { times_used: 0, name: 'x' };

		await preparePayload(payload, false);

		expect('times_used' in payload).toBe(false);
	});

	test('strips user_created on update but keeps it on create', async () => {
		const update: Record<string, any> = { user_created: 'someone-else' };
		await preparePayload(update, false);
		expect('user_created' in update).toBe(false);

		const create: Record<string, any> = { user_created: 'set-by-the-special' };
		await preparePayload(create, true);
		expect(create['user_created']).toBe('set-by-the-special');
	});
});

describe('preparePayload — field list', () => {
	test('accepts a comma separated string', async () => {
		const payload: Record<string, any> = { fields: 'title, body ,author.name' };

		await preparePayload(payload, true);

		expect(payload['fields']).toEqual(['title', 'body', 'author.name']);
	});

	test('normalises an empty list to null so the default applies', async () => {
		for (const value of ['', [], ['', '  '], 'none-of-these,,']) {
			const payload: Record<string, any> = { fields: value };
			await preparePayload(payload, true);
			if (value === 'none-of-these,,') expect(payload['fields']).toEqual(['none-of-these']);
			else expect(payload['fields']).toBeNull();
		}
	});

	test('drops non-string entries', async () => {
		const payload: Record<string, any> = { fields: ['title', null, 7, 'body'] };

		await preparePayload(payload, true);

		expect(payload['fields']).toEqual(['title', 'body']);
	});
});

const schema = {
	collections: {
		articles: { primary: 'id', fields: { id: { type: 'integer' } } },
	},
} as unknown as SchemaOverview;

/** Stands in for Directus' ItemsService: `assertCanShare` constructs it, so it must be newable. */
function stubServices(readOne: ReturnType<typeof vi.fn>) {
	class ItemsService {
		readOne = readOne;
	}

	return { services: { ItemsService }, readOne };
}

function servicesReturning(result: unknown) {
	return stubServices(vi.fn().mockResolvedValue(result));
}

function servicesThrowing() {
	return stubServices(vi.fn().mockRejectedValue(new Error('Forbidden')));
}

const db = {} as any;

describe('assertCanShare', () => {
	test('allows an editor who can read the item', async () => {
		const { services } = servicesReturning({ id: 1 });

		await expect(
			assertCanShare(services, { database: db, schema, accountability: { user: 'u', admin: false } as any }, 'articles', '1'),
		).resolves.toBeUndefined();
	});

	test('refuses when the editor cannot read the item', async () => {
		const { services } = servicesThrowing();

		await expect(
			assertCanShare(services, { database: db, schema, accountability: { user: 'u', admin: false } as any }, 'articles', '1'),
		).rejects.toMatchObject({ name: 'DirectusError', code: 'FORBIDDEN', status: 403 });
	});

	test('refuses when the read comes back empty', async () => {
		const { services } = servicesReturning(null);

		await expect(
			assertCanShare(services, { database: db, schema, accountability: { user: 'u', admin: false } as any }, 'articles', '1'),
		).rejects.toMatchObject({ code: 'FORBIDDEN' });
	});

	test('skips the check for an admin', async () => {
		const { services, readOne } = servicesReturning(null);

		await expect(
			assertCanShare(services, { database: db, schema, accountability: { user: 'a', admin: true } as any }, 'articles', '1'),
		).resolves.toBeUndefined();

		expect(readOne).not.toHaveBeenCalled();
	});

	test('skips the check for an internal call with no accountability', async () => {
		const { services, readOne } = servicesReturning(null);

		await expect(
			assertCanShare(services, { database: db, schema, accountability: null }, 'articles', '1'),
		).resolves.toBeUndefined();

		expect(readOne).not.toHaveBeenCalled();
	});

	test('rejects an unknown collection', async () => {
		const { services } = servicesReturning({ id: 1 });

		await expect(
			assertCanShare(services, { database: db, schema, accountability: { admin: false } as any }, 'ghosts', '1'),
		).rejects.toMatchObject({ code: 'INVALID_PAYLOAD', status: 400 });
	});

	test('rejects a payload with no target', async () => {
		const { services } = servicesReturning({ id: 1 });

		for (const [collection, item] of [
			['', '1'],
			['articles', ''],
		] as const) {
			await expect(
				assertCanShare(services, { database: db, schema, accountability: { admin: false } as any }, collection, item),
			).rejects.toMatchObject({ code: 'INVALID_PAYLOAD' });
		}
	});
});

describe('isRouteShadowed', () => {
	// Shapes copied from what Express 4 actually builds for each kind of mount.
	const atPath = (path: string) => ({
		name: 'router',
		regexp: Object.assign(new RegExp('^\\' + path + '\\/?(?=\\/|$)', 'i'), { fast_slash: false }),
	});

	const catchAll = () => ({
		name: 'router',
		regexp: Object.assign(/^\/?(?=\/|$)/i, { fast_slash: true }),
	});

	test('detects a router mounted on the route we serve from', () => {
		expect(isRouteShadowed([atPath('/items'), atPath('/share')])).toBe(true);
	});

	test("core's /shares router does not shadow /share", () => {
		// The whole reason the endpoint is mounted on `share` and not `shares`: on a Directus that
		// still ships the built-in feature, core's /shares router is mounted first and would answer
		// every request before the extension ever ran.
		expect(isRouteShadowed([atPath('/shares')], 'share')).toBe(false);
		expect(isRouteShadowed([atPath('/shares')], 'shares')).toBe(true);
	});

	test('uses the route the extension actually serves from by default', () => {
		expect(isRouteShadowed([atPath(`/${SHARES_ROUTE}`)])).toBe(true);
	});

	test('ignores the catch-all the extension router itself is mounted through', () => {
		// This mount matches every path, so without the fast_slash check it would always report true.
		expect(isRouteShadowed([catchAll()])).toBe(false);
		expect(isRouteShadowed([atPath('/items'), catchAll()])).toBe(false);
	});

	test('ignores unrelated routers and middleware', () => {
		expect(isRouteShadowed([atPath('/items'), atPath('/files'), { name: 'jsonParser' }])).toBe(false);
	});

	test('survives anything that is not a usable stack', () => {
		for (const value of [undefined, null, 'nope', {}, [null], [{ name: 'router' }]]) {
			expect(isRouteShadowed(value)).toBe(false);
		}
	});
});
