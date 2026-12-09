import { describe, expect, test } from 'vitest';
import { page, renderFields, type FieldMeta, type FileInfo, type ViewContext } from './lib/render.js';

const FILE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

function context(fields: Record<string, Partial<FieldMeta>> = {}, files: FileInfo[] = []): ViewContext {
	const fieldMeta = new Map<string, FieldMeta>();

	for (const [field, meta] of Object.entries(fields)) {
		fieldMeta.set(field, {
			field,
			type: 'string',
			interface: null,
			note: null,
			hidden: false,
			sort: null,
			...meta,
		});
	}

	return {
		base: '/share/11111111-1111-4111-8111-111111111111',
		branding: { name: 'Test project', color: '#6644ff', logo: null },
		files: new Map(files.map((file) => [file.id.toLowerCase(), file])),
		fieldMeta,
		nonce: 'test-nonce',
	};
}

describe('field rendering — escaping', () => {
	test('escapes a plain string field', () => {
		const html = renderFields(context(), { title: '<img src=x onerror=alert(1)>' }, new Set());

		expect(html).not.toContain('<img src=x');
		expect(html).toContain('&lt;img');
	});

	test('escapes field labels and notes', () => {
		const ctx = context({ title: { note: '</div><script>bad()</script>' } });
		const html = renderFields(ctx, { title: 'fine' }, new Set());

		expect(html).not.toContain('<script>');
		expect(html).toContain('&lt;script&gt;');
	});

	test('escapes keys of nested objects', () => {
		const html = renderFields(context({ author: { type: 'alias' } }), { author: { '<b>k</b>': 'v' } }, new Set());

		expect(html).not.toContain('<b>k</b>');
	});

	test('escapes values inside json blobs', () => {
		const ctx = context({ data: { type: 'json' } });
		const html = renderFields(ctx, { data: { note: '</pre><script>x</script>' } }, new Set());

		expect(html).not.toContain('<script>');
	});

	test('does not turn a javascript: value into a link', () => {
		const html = renderFields(context(), { link: 'javascript:alert(1)' }, new Set());

		expect(html).not.toContain('href="javascript:');
	});
});

describe('field rendering — rich text', () => {
	const ctx = context({ body: { interface: 'input-rich-text-html' } });

	test('puts stored HTML in a sandbox that cannot run scripts', () => {
		const html = renderFields(ctx, { body: '<p>Hello</p><script>steal()</script>' }, new Set());

		expect(html).toContain('<iframe class="rich"');
		expect(html).toContain('sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"');
		// No `allow-scripts`, so nothing inside the frame can execute.
		expect(html).not.toContain('allow-scripts');
	});

	test('escapes the document into the srcdoc attribute rather than emitting live markup', () => {
		const html = renderFields(ctx, { body: '<p>Hi</p>' }, new Set());

		// The markup must only ever appear escaped, inside the attribute.
		expect(html).toContain('&lt;p&gt;Hi&lt;/p&gt;');
		expect(html).not.toContain('<p>Hi</p>');
	});

	test('cannot break out of the srcdoc attribute with a quote', () => {
		const html = renderFields(ctx, { body: `"><script>alert(1)</script>` }, new Set());

		expect(html).not.toContain('"><script>');
		expect(html).toContain('&quot;');
	});

	test('rewrites embedded assets to the share proxy, but only for files in the payload', () => {
		const withFile = context({ body: { interface: 'input-rich-text-html' } }, [
			{ id: FILE_ID, type: 'image/png', title: 'Dot', filename_download: 'dot.png', filesize: 70 },
		]);

		const html = renderFields(withFile, { body: `<img src="/assets/${FILE_ID}">` }, new Set());
		expect(html).toContain(`/share/11111111-1111-4111-8111-111111111111/assets/${FILE_ID}`);

		const other = '99999999-8888-4777-8666-555555555555';
		const untouched = renderFields(ctx, { body: `<img src="/assets/${other}">` }, new Set());
		expect(untouched).toContain(`/assets/${other}`);
		expect(untouched).not.toContain(`/share/11111111-1111-4111-8111-111111111111/assets/${other}`);
	});
});

describe('field rendering — files', () => {
	const image: FileInfo = {
		id: FILE_ID,
		type: 'image/png',
		title: 'A <script> title',
		filename_download: 'dot.png',
		filesize: 1536,
	};

	test('renders an image through the share proxy with its name escaped', () => {
		const html = renderFields(context({ photo: {} }, [image]), { photo: FILE_ID }, new Set());

		expect(html).toContain(`<img src="/share/11111111-1111-4111-8111-111111111111/assets/${FILE_ID}`);
		expect(html).not.toContain('<script> title');
		expect(html).toContain('&lt;script&gt;');
	});

	test('renders a non-image as a download row', () => {
		const pdf: FileInfo = { ...image, type: 'application/pdf', filename_download: 'report.pdf', title: 'Report' };
		const html = renderFields(context({ doc: {} }, [pdf]), { doc: FILE_ID }, new Set());

		expect(html).toContain('class="filerow"');
		expect(html).toContain('?download');
		expect(html).toContain('1.5 KB');
	});

	test('treats svg as a download rather than inlining it', () => {
		// An SVG served inline is an HTML document; it stays a download instead.
		const svg: FileInfo = { ...image, type: 'image/svg+xml', filename_download: 'logo.svg' };
		const html = renderFields(context({ logo: {} }, [svg]), { logo: FILE_ID }, new Set());

		expect(html).toContain('class="filerow"');
		expect(html).not.toContain('<img src=');
	});
});

describe('field rendering — visibility and order', () => {
	test('hides fields the project hides, unless the share names them', () => {
		const ctx = context({ secret: { hidden: true }, title: {} });

		const hidden = renderFields(ctx, { title: 'T', secret: 'S' }, new Set());
		expect(hidden).not.toContain('>S<');

		const named = renderFields(ctx, { title: 'T', secret: 'S' }, new Set(['secret']));
		expect(named).toContain('>S<');
	});

	test('follows the field order configured in the project', () => {
		const ctx = context({ a: { sort: 2 }, b: { sort: 1 } });
		const html = renderFields(ctx, { a: 'first-in-payload', b: 'should-come-first' }, new Set());

		expect(html.indexOf('should-come-first')).toBeLessThan(html.indexOf('first-in-payload'));
	});

	test('says so when nothing is visible', () => {
		const html = renderFields(context({ secret: { hidden: true } }), { secret: 'S' }, new Set());

		expect(html).toContain('no visible fields');
	});

	test('shows empty values as a dash rather than blank', () => {
		const html = renderFields(context(), { a: null, b: '', c: [] }, new Set());

		expect(html.match(/&mdash;/g)?.length).toBe(3);
	});
});

describe('page shell', () => {
	test('escapes the title and the project name', () => {
		const ctx = context();
		ctx.branding.name = '<script>evil</script>';

		const html = page(ctx, { title: '</title><script>evil</script>', body: '' });

		expect(html).not.toContain('<script>evil</script>');
		expect(html).toContain('&lt;script&gt;');
	});

	test('carries the nonce on the one script it ships', () => {
		const html = page(context(), { title: 'T', body: '' });

		expect(html).toContain('<script nonce="test-nonce">');
		expect(html.match(/<script/g)?.length).toBe(1);
	});

	test('asks not to be indexed', () => {
		expect(page(context(), { title: 'T', body: '' })).toContain('noindex');
	});
});
