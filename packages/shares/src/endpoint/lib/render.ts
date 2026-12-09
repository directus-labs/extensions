import { escapeHtml, formatBytes, formatDate, formatTitle } from './html.js';
import { renderMarkdown } from './markdown.js';
import { styles } from './styles.js';

export interface FileInfo {
	id: string;
	type: string | null;
	title: string | null;
	filename_download: string | null;
	filesize: number | null;
}

export interface FieldMeta {
	field: string;
	type: string;
	interface: string | null;
	note: string | null;
	hidden: boolean;
	sort: number | null;
}

export interface Branding {
	name: string;
	color: string;
	logo: string | null;
}

export interface ViewContext {
	base: string;
	branding: Branding;
	files: Map<string, FileInfo>;
	fieldMeta: Map<string, FieldMeta>;
	nonce: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMBEDDED_ASSET = /\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

const RICH_HTML_INTERFACES = new Set(['input-rich-text-html', 'wysiwyg']);
const RICH_MD_INTERFACES = new Set(['input-rich-text-md', 'markdown']);

function assetUrl(ctx: ViewContext, id: string, query = ''): string {
	return `${ctx.base}/assets/${encodeURIComponent(id)}${query}`;
}

/** Point `/assets/<id>` URLs embedded in rich text at the share's own proxy. */
function rewriteAssets(ctx: ViewContext, html: string): string {
	return html.replace(EMBEDDED_ASSET, (match, id: string) =>
		ctx.files.has(id.toLowerCase()) ? assetUrl(ctx, id.toLowerCase()) : match,
	);
}

function renderFile(ctx: ViewContext, file: FileInfo): string {
	const name = file.title || file.filename_download || file.id;
	const isImage = (file.type ?? '').startsWith('image/') && file.type !== 'image/svg+xml';

	if (isImage) {
		const caption = [escapeHtml(name), file.filesize ? formatBytes(file.filesize) : null].filter(Boolean).join(' · ');

		return (
			`<figure class="file"><a href="${assetUrl(ctx, file.id)}" target="_blank" rel="noopener noreferrer">` +
			`<img src="${assetUrl(ctx, file.id, '?width=1400&quality=80&fit=inside')}" alt="${escapeHtml(name)}" loading="lazy">` +
			`</a><figcaption>${caption}</figcaption></figure>`
		);
	}

	const extension = (file.filename_download ?? '').split('.').pop() ?? '';

	return (
		`<div class="filerow"><div class="ext">${escapeHtml(extension.slice(0, 4))}</div>` +
		`<div class="meta"><div class="name">${escapeHtml(name)}</div>` +
		(file.filesize ? `<div class="size">${formatBytes(file.filesize)}</div>` : '') +
		`</div><a class="dl" href="${assetUrl(ctx, file.id, '?download')}" target="_blank" rel="noopener noreferrer">Download</a></div>`
	);
}

function renderRich(ctx: ViewContext, html: string): string {
	const doc =
		`<!DOCTYPE html><html><head><meta charset="utf-8"><base target="_blank">` +
		`<style>html{color-scheme:light dark}body{margin:0;font:15px/1.6 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#172940}` +
		`@media(prefers-color-scheme:dark){body{color:#e3e9f0}}` +
		`img,video{max-width:100%;height:auto}table{border-collapse:collapse}td,th{border:1px solid #8884;padding:4px 8px}` +
		`body>:first-child{margin-top:0}body>:last-child{margin-bottom:0}</style></head><body>${rewriteAssets(ctx, html)}</body></html>`;

	// `sandbox` without `allow-scripts` means nothing in the stored content can execute, even though
	// this page is served from the Directus origin. `allow-same-origin` is only there so the parent
	// can measure the document and size the frame to its content.
	return (
		`<iframe class="rich" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" ` +
		`loading="lazy" title="Content" srcdoc="${escapeHtml(doc)}"></iframe>`
	);
}

function renderScalar(ctx: ViewContext, value: unknown, meta: FieldMeta | undefined): string {
	if (typeof value === 'boolean') {
		return `<span class="badge ${value ? 'yes' : 'no'}">${value ? 'Yes' : 'No'}</span>`;
	}

	if (typeof value !== 'string') return escapeHtml(String(value));

	const type = meta?.type ?? '';
	const interfaceName = meta?.interface ?? '';

	if (UUID.test(value) && ctx.files.has(value.toLowerCase())) {
		return renderFile(ctx, ctx.files.get(value.toLowerCase())!);
	}

	if (RICH_HTML_INTERFACES.has(interfaceName)) return renderRich(ctx, value);

	if (RICH_MD_INTERFACES.has(interfaceName)) {
		return renderRich(ctx, renderMarkdown(value, (url) => url));
	}

	if (['timestamp', 'dateTime', 'date'].includes(type)) return escapeHtml(formatDate(value));

	if (/^https?:\/\//i.test(value) && value.length < 500) {
		return `<a href="${escapeHtml(value)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(value)}</a>`;
	}

	if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
		return `<a href="mailto:${escapeHtml(value)}">${escapeHtml(value)}</a>`;
	}

	if (value.includes('\n')) {
		return value
			.split(/\n{2,}/)
			.map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
			.join('');
	}

	return escapeHtml(value);
}

function renderValue(ctx: ViewContext, value: unknown, meta: FieldMeta | undefined, depth: number): string {
	if (value === null || value === undefined || value === '') {
		return '<span class="empty">&mdash;</span>';
	}

	if (Array.isArray(value)) {
		if (value.length === 0) return '<span class="empty">&mdash;</span>';

		const scalars = value.every((entry) => typeof entry !== 'object' || entry === null);

		if (scalars) {
			const fileLike = value.filter(
				(entry): entry is string => typeof entry === 'string' && ctx.files.has(entry.toLowerCase()),
			);

			if (fileLike.length === value.length) {
				return `<div class="grid">${fileLike
					.map((id) => renderFile(ctx, ctx.files.get(id.toLowerCase())!))
					.join('')}</div>`;
			}

			return `<div class="chips">${value
				.map((entry) => `<span class="badge">${escapeHtml(String(entry))}</span>`)
				.join('')}</div>`;
		}

		if (depth >= 3) return `<pre class="code">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;

		return `<div class="grid">${value
			.map((entry) => renderValue(ctx, entry, undefined, depth + 1))
			.join('')}</div>`;
	}

	if (typeof value === 'object') {
		const record = value as Record<string, unknown>;

		const id = typeof record['id'] === 'string' ? record['id'].toLowerCase() : null;

		if (id && ctx.files.has(id)) return renderFile(ctx, ctx.files.get(id)!);

		// A `json` field holds arbitrary data rather than a related record, so show it as data.
		if (meta?.type === 'json') {
			return `<pre class="code">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;
		}

		if (depth >= 3) return `<pre class="code">${escapeHtml(JSON.stringify(value, null, 2))}</pre>`;

		const entries = Object.entries(record);

		if (entries.length === 0) return '<span class="empty">&mdash;</span>';

		const inner = entries
			.map(
				([key, nested]) =>
					`<div class="field"><div class="label">${escapeHtml(formatTitle(key))}</div>` +
					`<div class="value">${renderValue(ctx, nested, undefined, depth + 1)}</div></div>`,
			)
			.join('');

		return `<div class="nested">${inner}</div>`;
	}

	return renderScalar(ctx, value, meta);
}

export function renderFields(ctx: ViewContext, item: Record<string, unknown>, explicit: Set<string>): string {
	const keys = Object.keys(item).filter((key) => {
		const meta = ctx.fieldMeta.get(key);
		// Fields the project hides in the admin app stay hidden here too, unless the link's author
		// named them explicitly when creating the share.
		return !meta?.hidden || explicit.has(key);
	});

	keys.sort((a, b) => {
		const sortA = ctx.fieldMeta.get(a)?.sort ?? null;
		const sortB = ctx.fieldMeta.get(b)?.sort ?? null;
		if (sortA === sortB) return 0;
		if (sortA === null) return 1;
		if (sortB === null) return -1;
		return sortA - sortB;
	});

	if (keys.length === 0) {
		return '<div class="field"><span class="empty">This item has no visible fields.</span></div>';
	}

	return keys
		.map((key) => {
			const meta = ctx.fieldMeta.get(key);

			return (
				`<div class="field"><div class="label">${escapeHtml(formatTitle(key))}</div>` +
				`<div class="value">${renderValue(ctx, item[key], meta, 0)}</div>` +
				(meta?.note ? `<div class="note">${escapeHtml(meta.note)}</div>` : '') +
				`</div>`
			);
		})
		.join('');
}

const RESIZER = `(function () {
	function fit(frame) {
		try {
			var doc = frame.contentDocument;
			if (!doc || !doc.documentElement) return;
			frame.style.height = Math.max(40, doc.documentElement.scrollHeight) + 'px';
		} catch (error) {
			frame.style.height = '420px';
		}
	}

	function all() { return document.querySelectorAll('iframe.rich'); }

	var frames = all();

	for (var i = 0; i < frames.length; i++) {
		(function (frame) {
			frame.addEventListener('load', function () { fit(frame); });
			fit(frame);
		})(frames[i]);
	}

	window.addEventListener('resize', function () {
		var current = all();
		for (var i = 0; i < current.length; i++) fit(current[i]);
	});
})();`;

export function page(ctx: ViewContext, options: { title: string; body: string; center?: boolean }): string {
	const brand = ctx.branding.logo
		? `<img src="/assets/${encodeURIComponent(ctx.branding.logo)}?width=96&height=48&fit=contain" alt="">`
		: '';

	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noarchive">
<meta name="referrer" content="same-origin">
<title>${escapeHtml(options.title)}</title>
<style nonce="${ctx.nonce}">${styles(ctx.branding.color)}</style>
</head>
<body>
<div class="wrap${options.center ? ' center' : ''}">
<div class="brand">${brand}<span>${escapeHtml(ctx.branding.name)}</span></div>
${options.body}
<footer class="page">Shared securely with Directus</footer>
</div>
<script nonce="${ctx.nonce}">${RESIZER}</script>
</body>
</html>`;
}
