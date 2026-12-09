import { describe, expect, test } from 'vitest';
import { collectFileIds } from '../endpoint/lib/collect-file-ids.js';
import { escapeHtml, formatTitle } from '../endpoint/lib/html.js';
import { renderMarkdown } from '../endpoint/lib/markdown.js';
import { shareFields } from '../endpoint/lib/resolve-share.js';
import type { ShareRecord } from './types.js';
import { hashPassword, isHashed, verifyPassword } from './password.js';
import { signSession, verifySession } from './session.js';

const SECRET = 'a-secret-that-is-at-least-32-bytes-long';

function share(overrides: Partial<ShareRecord> = {}): ShareRecord {
	return {
		id: '11111111-1111-4111-8111-111111111111',
		name: null,
		collection: 'articles',
		item: '1',
		fields: null,
		password: null,
		date_start: null,
		date_end: null,
		max_uses: null,
		times_used: 0,
		user_created: null,
		date_created: null,
		...overrides,
	};
}

describe('password hashing', () => {
	test('round-trips a correct password', async () => {
		const hash = await hashPassword('correct horse battery staple');

		expect(isHashed(hash)).toBe(true);
		await expect(verifyPassword('correct horse battery staple', hash)).resolves.toBe(true);
	});

	test('rejects a wrong password', async () => {
		const hash = await hashPassword('hunter2');

		await expect(verifyPassword('hunter3', hash)).resolves.toBe(false);
		await expect(verifyPassword('', hash)).resolves.toBe(false);
	});

	test('salts, so the same password hashes differently each time', async () => {
		const [a, b] = await Promise.all([hashPassword('same'), hashPassword('same')]);

		expect(a).not.toBe(b);
		await expect(verifyPassword('same', a)).resolves.toBe(true);
		await expect(verifyPassword('same', b)).resolves.toBe(true);
	});

	test('refuses anything that is not one of our hashes', async () => {
		// A plaintext value left in the column must never authenticate as itself.
		await expect(verifyPassword('plaintext', 'plaintext')).resolves.toBe(false);
		await expect(verifyPassword('x', '')).resolves.toBe(false);
		await expect(verifyPassword('x', 'scrypt$16384$8$1$$')).resolves.toBe(false);
		await expect(verifyPassword('x', 'argon2$whatever')).resolves.toBe(false);
	});
});

describe('share sessions', () => {
	test('accepts a token it just issued', () => {
		const { token } = signSession('share-a', SECRET, 60_000);

		expect(verifySession(token, 'share-a', SECRET)).toBe(true);
	});

	test('is bound to one share', () => {
		const { token } = signSession('share-a', SECRET, 60_000);

		expect(verifySession(token, 'share-b', SECRET)).toBe(false);
	});

	test('rejects a tampered expiry', () => {
		const { token } = signSession('share-a', SECRET, 60_000);
		const [id, , signature] = token.split('.');

		const forged = `${id}.${Date.now() + 10_000_000}.${signature}`;

		expect(verifySession(forged, 'share-a', SECRET)).toBe(false);
	});

	test('rejects a token signed with a different secret', () => {
		const { token } = signSession('share-a', 'another-secret-entirely-long-enough', 60_000);

		expect(verifySession(token, 'share-a', SECRET)).toBe(false);
	});

	test('rejects an expired token', () => {
		const { token } = signSession('share-a', SECRET, -1_000);

		expect(verifySession(token, 'share-a', SECRET)).toBe(false);
	});

	test('rejects junk', () => {
		expect(verifySession(undefined, 'share-a', SECRET)).toBe(false);
		expect(verifySession('', 'share-a', SECRET)).toBe(false);
		expect(verifySession('nodots', 'share-a', SECRET)).toBe(false);
		expect(verifySession('share-a.123.', 'share-a', SECRET)).toBe(false);
	});
});

describe('share field list', () => {
	test('falls back to the item’s own fields', () => {
		expect(shareFields(share())).toEqual(['*']);
		expect(shareFields(share({ fields: [] }))).toEqual(['*']);
		expect(shareFields(share({ fields: '[]' }))).toEqual(['*']);
	});

	test('reads a stored array', () => {
		expect(shareFields(share({ fields: ['title', 'author.name'] }))).toEqual(['title', 'author.name']);
	});

	test('reads a JSON string, as some drivers return json columns', () => {
		expect(shareFields(share({ fields: '["title","body"]' }))).toEqual(['title', 'body']);
	});

	test('falls back to a comma separated string', () => {
		expect(shareFields(share({ fields: 'title, body ,author.name' }))).toEqual(['title', 'body', 'author.name']);
	});

	test('drops non-string entries', () => {
		expect(shareFields(share({ fields: '["title",null,7,"body"]' }))).toEqual(['title', 'body']);
	});

	test('trims, and treats a blank list as unset', () => {
		expect(shareFields(share({ fields: [' title ', 'body'] }))).toEqual(['title', 'body']);
		expect(shareFields(share({ fields: ['  ', ''] }))).toEqual(['*']);
	});
});

describe('file id collection', () => {
	const file = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
	const other = '99999999-8888-4777-8666-555555555555';

	test('finds ids at any depth', () => {
		const ids = collectFileIds({ image: file, nested: { deep: [{ id: other }] } });

		expect(ids.has(file)).toBe(true);
		expect(ids.has(other)).toBe(true);
	});

	test('finds assets embedded in rich text', () => {
		const ids = collectFileIds({ body: `<p><img src="/assets/${file}?width=600"></p>` });

		expect(ids.has(file)).toBe(true);
	});

	test('normalises case', () => {
		expect(collectFileIds({ image: file.toUpperCase() }).has(file)).toBe(true);
	});

	test('does not invent ids that are not in the payload', () => {
		const ids = collectFileIds({ title: 'An article', count: 3, flag: true, nothing: null });

		expect(ids.size).toBe(0);
	});

	test('stops recursing on deeply nested structures', () => {
		let payload: any = file;
		for (let i = 0; i < 40; i++) payload = { next: payload };

		expect(() => collectFileIds(payload)).not.toThrow();
	});
});

describe('html escaping', () => {
	test('neutralises markup', () => {
		expect(escapeHtml('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
		expect(escapeHtml(`" onload='x'`)).toBe('&quot; onload=&#39;x&#39;');
		expect(escapeHtml('a & b')).toBe('a &amp; b');
	});

	test('labels fields the way the app does', () => {
		expect(formatTitle('first_name')).toBe('First Name');
		expect(formatTitle('firstName')).toBe('First Name');
		expect(formatTitle('date-created')).toBe('Date Created');
	});
});

describe('markdown rendering', () => {
	test('escapes before formatting, so stored markup cannot survive', () => {
		const html = renderMarkdown('<img src=x onerror=alert(1)>', (url) => url);

		expect(html).not.toContain('<img src=x');
		expect(html).toContain('&lt;img');
	});

	test('drops javascript: links', () => {
		const html = renderMarkdown('[click](javascript:alert(1))', (url) => url);

		expect(html).not.toContain('javascript:');
		expect(html).toContain('click');
	});

	test('still renders the ordinary cases', () => {
		expect(renderMarkdown('# Title', (url) => url)).toContain('<h2>Title</h2>');
		expect(renderMarkdown('**bold**', (url) => url)).toContain('<strong>bold</strong>');
		expect(renderMarkdown('- one\n- two', (url) => url)).toContain('<li>one</li>');
		expect(renderMarkdown('[docs](https://directus.io)', (url) => url)).toContain('href="https://directus.io"');
	});
});
