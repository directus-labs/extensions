import { defineHook } from '@directus/extensions-sdk';
import type { SchemaOverview } from '@directus/types';
import { SHARES_COLLECTION, SHARES_ROUTE } from '../shared/constants.js';
import { bootstrap, REQUIRED_FIELDS } from './lib/bootstrap.js';
import { isRouteShadowed } from './lib/detect-shadowing.js';
import { preparePayload } from './lib/prepare-payload.js';
import { assertCanShare } from './lib/validate-target.js';

export default defineHook(({ init, filter, action, schedule }, context) => {
	const { services, database, getSchema, logger } = context;

	let bootstrapRun: Promise<boolean> | null = null;

	/**
	 * Prepare the collection once per process.
	 *
	 * Deliberately lazy rather than a flag set by `init`: Directus re-imports extensions on reload
	 * without re-firing init hooks, so anything that depended on a flag set at boot would quietly
	 * stop working for the rest of the process' life.
	 */
	function ensureCollection(): Promise<boolean> {
		if (!bootstrapRun) {
			bootstrapRun = bootstrap(context).catch((error) => {
				logger.error(error, '[shares] Failed to prepare the shares collection.');
				bootstrapRun = null;
				return false;
			});
		}

		return bootstrapRun;
	}

	init('app.after', () => {
		void ensureCollection();
	});

	// Warn if the route this extension serves from is already taken — see `isRouteShadowed`.
	init('routes.custom.after', (meta) => {
		try {
			const app = (meta as Record<string, any>)['app'];

			if (isRouteShadowed(app?._router?.stack ?? app?.router?.stack)) {
				logger.warn(
					`[shares] Something is already mounted on /${SHARES_ROUTE} — most likely this Directus still has the built-in shares feature, whose routes take precedence. Links from this extension will not resolve until that is gone.`,
				);
			}
		} catch {
			// Route introspection is best effort and must never affect boot.
		}
	});

	/**
	 * Is the `shares` collection the one this extension manages?
	 *
	 * A project could already have an unrelated collection by that name, and we must not start
	 * hashing a column of theirs. This is a question about the schema, not about boot order, so it
	 * gives the same answer on every call.
	 */
	function isOurCollection(schema: SchemaOverview): boolean {
		const collection = schema.collections[SHARES_COLLECTION];
		if (!collection) return false;

		return REQUIRED_FIELDS.every((field) => field in collection.fields);
	}

	filter(`${SHARES_COLLECTION}.items.create`, async (payload: any, _meta, eventContext) => {
		const schema = eventContext.schema ?? (await getSchema());

		if (!isOurCollection(schema)) return payload;

		await preparePayload(payload, true);

		await assertCanShare(
			services,
			{
				database: eventContext.database ?? database,
				schema,
				accountability: eventContext.accountability ?? null,
			},
			payload['collection'],
			String(payload['item']),
		);

		return payload;
	});

	filter(`${SHARES_COLLECTION}.items.update`, async (payload: any, meta: any, eventContext) => {
		const schema = eventContext.schema ?? (await getSchema());

		if (!isOurCollection(schema)) return payload;

		await preparePayload(payload, false);

		// Re-pointing a link at a different item means the editor has to be allowed to share that one.
		if ('collection' in payload || 'item' in payload) {
			const knex = eventContext.database ?? database;
			const keys: string[] = meta?.keys ?? [];

			const rows = keys.length
				? await knex.select('collection', 'item').from(SHARES_COLLECTION).whereIn('id', keys)
				: [];

			const targets = new Map<string, Set<string>>();

			for (const row of rows) {
				const collection = payload['collection'] ?? row.collection;
				const item = String(payload['item'] ?? row.item);

				if (!targets.has(collection)) targets.set(collection, new Set());
				targets.get(collection)!.add(item);
			}

			for (const [collection, items] of targets) {
				for (const item of items) {
					await assertCanShare(
						services,
						{ database: knex, schema, accountability: eventContext.accountability ?? null },
						collection,
						item,
					);
				}
			}
		}

		return payload;
	});

	// Links pointing at an item that no longer exists are dead weight, so they go with the item.
	action('items.delete', async ({ collection, payload }) => {
		if (collection === SHARES_COLLECTION) return;

		const keys = (Array.isArray(payload) ? payload : [payload]).map(String);
		if (keys.length === 0) return;

		try {
			if (!isOurCollection(await getSchema())) return;

			await database(SHARES_COLLECTION).where('collection', collection).whereIn('item', keys).delete();
		} catch (error) {
			logger.warn(error, '[shares] Could not clean up shares for deleted items.');
		}
	});

	// Long-expired links are noise in the list; sweep them once a day.
	schedule('0 3 * * *', async () => {
		try {
			if (!isOurCollection(await getSchema())) return;

			const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

			const deleted = await database(SHARES_COLLECTION)
				.whereNotNull('date_end')
				.andWhere('date_end', '<', cutoff)
				.delete();

			if (deleted > 0) logger.info(`[shares] Removed ${deleted} share(s) that expired over 30 days ago.`);
		} catch (error) {
			logger.warn(error, '[shares] Share cleanup failed.');
		}
	});
});
