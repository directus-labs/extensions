import { defineEndpoint } from '@directus/extensions-sdk';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import {
	MAX_ASSET_DIMENSION,
	SESSION_COOKIE_NAME,
	SESSION_TTL_MS,
	SHARES_COLLECTION,
	SHARES_ROUTE,
	UUID_REGEX,
} from '../shared/constants.js';
import { verifyPassword } from '../shared/password.js';
import { signSession, verifySession } from '../shared/session.js';
import type { ShareRecord } from '../shared/types.js';
import { readForm } from './lib/body.js';
import { collectFileIds } from './lib/collect-file-ids.js';
import { escapeHtml, formatDate } from './lib/html.js';
import { clearAttempts, recordAttempt, tooManyAttempts } from './lib/rate-limit.js';
import { countUse, resolveShare, shareFields, type ShareState } from './lib/resolve-share.js';
import {
	page,
	renderFields,
	type Branding,
	type FieldMeta,
	type FileInfo,
	type ViewContext,
} from './lib/render.js';

const FIT_VALUES = new Set(['cover', 'contain', 'inside', 'outside']);
const FORMAT_VALUES = new Set(['jpg', 'jpeg', 'png', 'webp', 'tiff', 'avif', 'auto']);

export default defineEndpoint({
	id: SHARES_ROUTE,

	handler(router, { services, database, getSchema, env, logger }) {
		const { ItemsService, AssetsService } = services as any;

		const secret = String(env['SECRET'] ?? '');

		function basePath(req: Request, id: string): string {
			// `req.baseUrl` is whatever the endpoint ended up mounted on, so the links we emit keep
			// working if the route name is ever changed in the manifest.
			return `${req.baseUrl || `/${SHARES_ROUTE}`}/${encodeURIComponent(id)}`;
		}

		async function branding(): Promise<Branding> {
			try {
				const settings = await database
					.select('project_name', 'project_color', 'project_logo')
					.from('directus_settings')
					.first();

				return {
					name: settings?.project_name || 'Directus',
					color: /^#[0-9a-f]{3,8}$/i.test(settings?.project_color ?? '') ? settings.project_color : '#6644ff',
					logo: settings?.project_logo ?? null,
				};
			} catch {
				return { name: 'Directus', color: '#6644ff', logo: null };
			}
		}

		function secureHeaders(res: Response, nonce: string) {
			res.setHeader(
				'Content-Security-Policy',
				[
					`default-src 'none'`,
					`img-src 'self' data: https:`,
					`media-src 'self' https:`,
					`style-src 'unsafe-inline'`,
					`font-src 'self' data:`,
					`script-src 'nonce-${nonce}'`,
					`frame-src 'self'`,
					`form-action 'self'`,
					`base-uri 'none'`,
					`object-src 'none'`,
					`frame-ancestors 'none'`,
				].join('; '),
			);

			res.setHeader('X-Frame-Options', 'DENY');
			res.setHeader('X-Content-Type-Options', 'nosniff');
			res.setHeader('Referrer-Policy', 'same-origin');
			res.setHeader('X-Robots-Tag', 'noindex, nofollow');
			// A share link is per-recipient and can be revoked at any time, so nothing about it may
			// be held in a shared cache.
			res.setHeader('Cache-Control', 'no-store, private');
			res.setHeader('Content-Type', 'text/html; charset=utf-8');
		}

		async function shell(req: Request, res: Response, status: number, title: string, body: string) {
			const nonce = randomBytes(16).toString('base64');
			secureHeaders(res, nonce);

			const ctx: ViewContext = {
				base: basePath(req, 'unknown'),
				branding: await branding(),
				files: new Map(),
				fieldMeta: new Map(),
				nonce,
			};

			res.status(status).send(page(ctx, { title, body, center: true }));
		}

		function message(heading: string, text: string): string {
			return `<header class="page"><h1>${escapeHtml(heading)}</h1><p class="sub">${escapeHtml(text)}</p></header>`;
		}

		/**
		 * Turn a non-usable share into the page a recipient should see.
		 *
		 * `max_uses` counts how many people the link let in, so it is only ever enforced when a new
		 * visitor arrives. Someone already reading keeps their session until it expires — otherwise a
		 * single-use link would break the moment its recipient refreshed the page.
		 */
		function unavailable(
			state: ShareState,
			session: boolean,
		): { status: number; heading: string; text: string } | null {
			if (state.status === 'used_up' && session) return null;

			switch (state.status) {
				case 'not_found':
					return { status: 404, heading: 'Link not found', text: 'This share link does not exist, or it has been revoked.' };
				case 'expired':
					return { status: 410, heading: 'Link expired', text: 'This share link is no longer available.' };
				case 'not_started':
					return {
						status: 403,
						heading: 'Not available yet',
						text: `This share link becomes available on ${formatDate(state.share.date_start!)}.`,
					};
				case 'used_up':
					return {
						status: 410,
						heading: 'Link used up',
						text: 'This share link has reached the maximum number of uses.',
					};
				default:
					return null;
			}
		}

		function hasSession(req: Request, id: string): boolean {
			const cookies = (req as any).cookies ?? {};
			return verifySession(cookies[SESSION_COOKIE_NAME], id, secret);
		}

		function grantSession(req: Request, res: Response, id: string) {
			const { token } = signSession(id, secret, SESSION_TTL_MS);

			res.cookie(SESSION_COOKIE_NAME, token, {
				httpOnly: true,
				sameSite: 'lax',
				secure: req.protocol === 'https' || req.get('x-forwarded-proto') === 'https',
				maxAge: SESSION_TTL_MS,
				path: basePath(req, id),
			});
		}

		/** Read the shared item with the exact query the share was created with. */
		async function readItem(share: ShareRecord): Promise<Record<string, unknown> | null> {
			const schema = await getSchema();

			const collection = schema.collections[share.collection];
			if (!collection) return null;

			const primaryField = collection.fields[collection.primary];

			const key =
				primaryField && ['integer', 'bigInteger'].includes(primaryField.type) ? Number(share.item) : share.item;

			if (typeof key === 'number' && Number.isNaN(key)) return null;

			// Reads run without accountability — the share itself is the authorisation, and it was only
			// allowed to exist because its creator could read this item. Nothing from the request shapes
			// the query: the collection, the key and the field list all come from the stored record, so
			// a link can never be widened by whoever holds it.
			const itemsService = new ItemsService(share.collection, {
				knex: database,
				schema,
				accountability: null,
			});

			try {
				return await itemsService.readOne(key, { fields: shareFields(share) });
			} catch (error) {
				logger.warn(error, `[shares] Could not read ${share.collection}/${share.item} for share ${share.id}.`);
				return null;
			}
		}

		async function fileMap(item: unknown): Promise<Map<string, FileInfo>> {
			const ids = [...collectFileIds(item)];
			const map = new Map<string, FileInfo>();

			if (ids.length === 0) return map;

			try {
				const rows = await database
					.select('id', 'type', 'title', 'filename_download', 'filesize')
					.from('directus_files')
					.whereIn('id', ids);

				for (const row of rows) {
					map.set(String(row.id).toLowerCase(), {
						id: String(row.id),
						type: row.type ?? null,
						title: row.title ?? null,
						filename_download: row.filename_download ?? null,
						filesize: row.filesize === null || row.filesize === undefined ? null : Number(row.filesize),
					});
				}
			} catch (error) {
				logger.warn(error, '[shares] Could not resolve files referenced by a shared item.');
			}

			return map;
		}

		async function fieldMetaMap(collection: string): Promise<Map<string, FieldMeta>> {
			const schema = await getSchema();
			const map = new Map<string, FieldMeta>();

			const schemaFields = schema.collections[collection]?.fields ?? {};

			let rows: any[] = [];

			try {
				rows = await database
					.select('field', 'interface', 'note', 'hidden', 'sort')
					.from('directus_fields')
					.where('collection', collection);
			} catch {
				rows = [];
			}

			for (const [field, info] of Object.entries(schemaFields)) {
				map.set(field, {
					field,
					type: (info as any).type,
					interface: null,
					note: null,
					hidden: false,
					sort: null,
				});
			}

			for (const row of rows) {
				const existing = map.get(row.field);

				map.set(row.field, {
					field: row.field,
					type: existing?.type ?? 'unknown',
					interface: row.interface ?? null,
					note: row.note ?? null,
					hidden: row.hidden === true || row.hidden === 1,
					sort: row.sort === null || row.sort === undefined ? null : Number(row.sort),
				});
			}

			return map;
		}

		function passwordForm(req: Request, share: ShareRecord, error: string | null): string {
			const title = share.name || 'Protected link';

			return (
				`<div class="auth-wrap"><header class="page"><h1>${escapeHtml(title)}</h1>` +
				`<p class="sub">This link is password protected.</p></header>` +
				(error ? `<div class="notice error">${escapeHtml(error)}</div>` : '') +
				`<form class="auth" method="post" action="${basePath(req, share.id)}/auth">` +
				`<label for="share-password">Password</label>` +
				`<input id="share-password" name="password" type="password" autocomplete="current-password" autofocus required>` +
				`<button type="submit">View</button></form></div>`
			);
		}

		// ---------------------------------------------------------------------------------------
		// Public metadata — enough for a custom front-end to decide what to show, never any data.
		// ---------------------------------------------------------------------------------------
		router.get('/:id/info', async (req, res) => {
			const id = String(req.params['id']);

			if (!UUID_REGEX.test(id)) {
				res.status(404).json({ errors: [{ message: 'Share not found.' }] });
				return;
			}

			const state = await resolveShare(database, id);

			res.setHeader('Cache-Control', 'no-store, private');

			if (state.status === 'not_found') {
				res.status(404).json({ errors: [{ message: 'Share not found.' }] });
				return;
			}

			const { share } = state;

			res.json({
				data: {
					id: share.id,
					name: share.name,
					collection: share.collection,
					status: state.status,
					password_required: Boolean(share.password),
					authenticated: hasSession(req, id),
					date_start: share.date_start,
					date_end: share.date_end,
					max_uses: share.max_uses,
					times_used: share.times_used ?? 0,
					uses_left: share.max_uses === null ? null : Math.max(0, share.max_uses - (share.times_used ?? 0)),
				},
			});
		});

		// ---------------------------------------------------------------------------------------
		// Password submission. Doubles as the form target for the viewer and as a JSON endpoint.
		// ---------------------------------------------------------------------------------------
		router.post('/:id/auth', async (req, res) => {
			const id = String(req.params['id']);
			const wantsJson = (req.get('accept') ?? '').includes('application/json');

			const fail = async (status: number, text: string) => {
				if (wantsJson) {
					res.status(status).json({ errors: [{ message: text }] });
					return;
				}

				await shell(req, res, status, 'Unavailable', message('Unavailable', text));
			};

			if (!UUID_REGEX.test(id)) return fail(404, 'Share not found.');

			const state = await resolveShare(database, id);
			const session = hasSession(req, id);
			const blocked = unavailable(state, session);

			if (blocked) return fail(blocked.status, blocked.text);

			const { share } = state as { share: ShareRecord };

			const throttleKey = `${req.ip}:${id}`;

			if (tooManyAttempts(throttleKey)) {
				return fail(429, 'Too many attempts. Please wait a few minutes and try again.');
			}

			const form = await readForm(req);
			const password = form.get('password') ?? '';

			if (share.password) {
				recordAttempt(throttleKey);

				if (!password || !(await verifyPassword(password, share.password))) {
					if (wantsJson) {
						res.status(401).json({ errors: [{ message: 'Incorrect password.' }] });
						return;
					}

					const nonce = randomBytes(16).toString('base64');
					secureHeaders(res, nonce);

					const ctx: ViewContext = {
						base: basePath(req, id),
						branding: await branding(),
						files: new Map(),
						fieldMeta: new Map(),
						nonce,
					};

					res.status(401).send(
						page(ctx, {
							title: share.name || 'Protected link',
							body: passwordForm(req, share, 'Incorrect password. Please try again.'),
							center: true,
						}),
					);

					return;
				}

				clearAttempts(throttleKey);
			}

			if (!session) {
				grantSession(req, res, id);
				await countUse(database, id);
			}

			if (wantsJson) {
				res.json({ data: { authenticated: true } });
				return;
			}

			res.redirect(303, basePath(req, id));
		});

		// ---------------------------------------------------------------------------------------
		// Email a link to someone. Authenticated: you can only send a link you are allowed to read,
		// which is what keeps this from becoming an open relay for the project's mail server.
		// ---------------------------------------------------------------------------------------
		router.post('/:id/invite', async (req, res) => {
			const id = String(req.params['id']);
			const accountability = (req as any).accountability;

			res.setHeader('Cache-Control', 'no-store, private');

			if (!accountability?.user) {
				res.status(401).json({ errors: [{ message: 'You have to be logged in to send an invite.' }] });
				return;
			}

			if (!UUID_REGEX.test(id)) {
				res.status(404).json({ errors: [{ message: 'Share not found.' }] });
				return;
			}

			const emails: unknown = (req.body ?? {})['emails'];

			const recipients = (Array.isArray(emails) ? emails : [emails])
				.filter((entry): entry is string => typeof entry === 'string')
				.map((entry) => entry.trim())
				.filter((entry) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry))
				.slice(0, 25);

			if (recipients.length === 0) {
				res.status(400).json({ errors: [{ message: 'Provide at least one valid email address.' }] });
				return;
			}

			const schema = await getSchema();

			// Read the share as the caller, so Directus' own permissions decide whether they may send it.
			let share: ShareRecord;

			try {
				const sharesService = new ItemsService(SHARES_COLLECTION, { knex: database, schema, accountability });
				share = await sharesService.readOne(id, { fields: ['id', 'name', 'collection'] });
			} catch {
				res.status(403).json({ errors: [{ message: `You don't have permission to send this link.` }] });
				return;
			}

			if (!share) {
				res.status(404).json({ errors: [{ message: 'Share not found.' }] });
				return;
			}

			let senderName = 'Someone';

			try {
				const { UsersService } = services as any;
				const usersService = new UsersService({ knex: database, schema, accountability: null });
				const user = await usersService.readOne(accountability.user, { fields: ['first_name', 'last_name', 'email'] });

				senderName = [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || 'Someone';
			} catch {
				// Fall back to the generic greeting rather than failing the whole request.
			}

			const publicUrl = String(env['PUBLIC_URL'] ?? '').replace(/\/+$/, '');
			const link = `${publicUrl}${basePath(req, share.id)}`;
			const label = share.name || share.collection;

			const { MailService } = services as any;
			const mailService = new MailService({ schema, accountability });

			const html =
				`<p>${escapeHtml(senderName)} shared <strong>${escapeHtml(label)}</strong> with you.</p>` +
				`<p><a href="${escapeHtml(link)}">Open the link</a></p>` +
				`<p style="color:#6b7a90;font-size:13px">If you weren't expecting this, you can ignore this email.</p>`;

			const results = await Promise.allSettled(
				recipients.map((to) =>
					mailService.send({
						to,
						subject: `${senderName} shared ${label} with you`,
						template: { name: 'base', data: { html } },
					}),
				),
			);

			const failed = results.filter((result) => result.status === 'rejected');

			if (failed.length > 0) {
				logger.warn(`[shares] ${failed.length} of ${recipients.length} invite email(s) failed for share ${id}.`);
			}

			if (failed.length === recipients.length) {
				res.status(502).json({ errors: [{ message: 'The invite could not be sent. Check the mail configuration.' }] });
				return;
			}

			res.json({ data: { sent: recipients.length - failed.length, failed: failed.length } });
		});

		// ---------------------------------------------------------------------------------------
		// The shared item as JSON, for anyone building their own front-end on top of a share link.
		// ---------------------------------------------------------------------------------------
		router.get('/:id/item', async (req, res) => {
			const id = String(req.params['id']);

			res.setHeader('Cache-Control', 'no-store, private');

			if (!UUID_REGEX.test(id)) {
				res.status(404).json({ errors: [{ message: 'Share not found.' }] });
				return;
			}

			const state = await resolveShare(database, id);
			const session = hasSession(req, id);
			const blocked = unavailable(state, session);

			if (blocked) {
				res.status(blocked.status).json({ errors: [{ message: blocked.text }] });
				return;
			}

			const { share } = state as { share: ShareRecord };

			if (share.password && !session) {
				res.status(401).json({ errors: [{ message: 'This share is password protected.' }] });
				return;
			}

			if (!session) {
				grantSession(req, res, id);
				await countUse(database, id);
			}

			const item = await readItem(share);

			if (!item) {
				res.status(404).json({ errors: [{ message: 'The shared item is no longer available.' }] });
				return;
			}

			res.json({ data: item, meta: { collection: share.collection, share: share.id } });
		});

		// ---------------------------------------------------------------------------------------
		// Asset proxy, limited to files the shared item actually references.
		// ---------------------------------------------------------------------------------------
		router.get('/:id/assets/:fileId', async (req, res, next) => {
			const id = String(req.params['id']);
			const fileId = String(req.params['fileId']).toLowerCase();

			if (!UUID_REGEX.test(id) || !UUID_REGEX.test(fileId)) {
				res.status(404).end();
				return;
			}

			const state = await resolveShare(database, id);
			const session = hasSession(req, id);

			if (state.status === 'not_found' || unavailable(state, session)) {
				res.status(404).end();
				return;
			}

			const { share } = state as { share: ShareRecord };

			if (share.password && !session) {
				res.status(401).end();
				return;
			}

			const item = await readItem(share);

			if (!item) {
				res.status(404).end();
				return;
			}

			// The file has to be reachable from the payload this link already shows. Without this the
			// proxy would be an unauthenticated read handle on the entire file library.
			if (!collectFileIds(item).has(fileId)) {
				res.status(403).end();
				return;
			}

			const transformationParams: Record<string, unknown> = {};

			const width = Number(req.query['width']);
			const height = Number(req.query['height']);
			const quality = Number(req.query['quality']);
			const fit = String(req.query['fit'] ?? '');
			const format = String(req.query['format'] ?? '');

			if (Number.isFinite(width) && width > 0) transformationParams['width'] = Math.min(width, MAX_ASSET_DIMENSION);
			if (Number.isFinite(height) && height > 0) {
				transformationParams['height'] = Math.min(height, MAX_ASSET_DIMENSION);
			}

			if (Number.isFinite(quality) && quality > 0) transformationParams['quality'] = Math.min(quality, 100);
			if (FIT_VALUES.has(fit)) transformationParams['fit'] = fit;
			if (FORMAT_VALUES.has(format)) transformationParams['format'] = format;

			let acceptFormat: string | undefined;

			if (transformationParams['format'] === 'auto') {
				const accept = req.get('accept') ?? '';
				if (accept.includes('image/avif')) acceptFormat = 'avif';
				else if (accept.includes('image/webp')) acceptFormat = 'webp';
			}

			try {
				const assetsService = new AssetsService({
					knex: database,
					schema: await getSchema(),
					accountability: null,
				});

				const { stream, file, stat } = await assetsService.getAsset(
					fileId,
					{ transformationParams, acceptFormat },
					undefined,
					true,
				);

				const filename = file.filename_download ?? file.id;

				res.setHeader('Content-Type', file.type ?? 'application/octet-stream');
				res.setHeader('Content-Length', stat.size);
				res.setHeader('X-Content-Type-Options', 'nosniff');
				// Private only: a share link is not public content and must not land in a shared cache.
				res.setHeader('Cache-Control', 'private, max-age=3600');
				res.setHeader(
					'Content-Disposition',
					'download' in req.query
						? `attachment; filename="${filename.replace(/["\\\r\n]/g, '')}"`
						: `inline; filename="${filename.replace(/["\\\r\n]/g, '')}"`,
				);

				if (req.method.toLowerCase() === 'head') {
					res.status(200).end();
					return;
				}

				const readable = await stream();
				readable.on('error', next);
				readable.pipe(res);
			} catch (error) {
				logger.warn(error, `[shares] Could not serve file ${fileId} for share ${id}.`);
				res.status(404).end();
			}
		});

		// ---------------------------------------------------------------------------------------
		// The viewer itself.
		// ---------------------------------------------------------------------------------------
		router.get('/:id', async (req, res) => {
			const id = String(req.params['id']);

			if (!UUID_REGEX.test(id)) {
				await shell(req, res, 404, 'Link not found', message('Link not found', 'This share link does not exist.'));
				return;
			}

			const state = await resolveShare(database, id);
			const session = hasSession(req, id);
			const blocked = unavailable(state, session);

			if (blocked) {
				await shell(req, res, blocked.status, blocked.heading, message(blocked.heading, blocked.text));
				return;
			}

			const { share } = state as { share: ShareRecord };

			const nonce = randomBytes(16).toString('base64');

			if (share.password && !session) {
				secureHeaders(res, nonce);

				const ctx: ViewContext = {
					base: basePath(req, id),
					branding: await branding(),
					files: new Map(),
					fieldMeta: new Map(),
					nonce,
				};

				res.status(200).send(
					page(ctx, {
						title: share.name || 'Protected link',
						body: passwordForm(req, share, null),
						center: true,
					}),
				);

				return;
			}

			// A fresh visitor counts as one use; reloading the page on an existing session does not.
			if (!session) {
				grantSession(req, res, id);
				await countUse(database, id);
			}

			const item = await readItem(share);

			if (!item) {
				await shell(
					req,
					res,
					404,
					'Item unavailable',
					message('Item unavailable', 'The item behind this link is no longer available.'),
				);

				return;
			}

			const ctx: ViewContext = {
				base: basePath(req, id),
				branding: await branding(),
				files: await fileMap(item),
				fieldMeta: await fieldMetaMap(share.collection),
				nonce,
			};

			const explicit = new Set(shareFields(share).map((field) => field.split('.')[0]!));

			const usesLeft = share.max_uses === null ? null : Math.max(0, share.max_uses - ((share.times_used ?? 0) + 1));

			const notices: string[] = [];

			if (share.date_end) {
				notices.push(`<div class="notice">This link expires on ${escapeHtml(formatDate(share.date_end))}.</div>`);
			}

			if (usesLeft !== null && usesLeft <= 3) {
				notices.push(
					`<div class="notice warn">${
						usesLeft === 0 ? 'This was the last available use of this link.' : `${usesLeft} use(s) left on this link.`
					}</div>`,
				);
			}

			const heading = share.name || `Shared ${share.collection}`;

			const body =
				`<header class="page"><h1>${escapeHtml(heading)}</h1>` +
				`<p class="sub">Shared from ${escapeHtml(share.collection)}</p></header>` +
				notices.join('') +
				`<div class="card">${renderFields(ctx, item, explicit)}</div>`;

			secureHeaders(res, nonce);
			res.status(200).send(page(ctx, { title: heading, body }));
		});

		router.get('/', (_req, res) => {
			res.status(404).json({ errors: [{ message: `No share specified.` }] });
		});

		logger.info(`[shares] Share links are served from /${SHARES_ROUTE}/:id (records live in "${SHARES_COLLECTION}").`);
	},
});
