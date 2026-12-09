import type { Accountability, SchemaOverview } from '@directus/types';
import type { Knex } from 'knex';
import { forbidden, invalidPayload } from '../../shared/errors.js';

/**
 * Make sure whoever is creating the link can actually read the item they're pointing it at.
 *
 * Without this, anyone allowed to create a row in `shares` could publish any item in the project,
 * because the public endpoint reads with elevated access. Core shares gated this behind a dedicated
 * `share` action on the policy; the closest equivalent available to an extension is to replay the
 * read as the creator and see whether Directus allows it.
 */
export async function assertCanShare(
	services: any,
	context: { database: Knex; schema: SchemaOverview; accountability: Accountability | null },
	collection: string,
	item: string,
): Promise<void> {
	const { ItemsService } = services;

	if (!collection || item === undefined || item === null || item === '') {
		throw invalidPayload('A share needs both a collection and an item.');
	}

	const collectionInfo = context.schema.collections[collection];

	if (!collectionInfo) {
		throw invalidPayload(`Collection "${collection}" does not exist.`);
	}

	// An admin request — or an internal one with no accountability — has nothing to check against.
	if (context.accountability === null || context.accountability.admin === true) return;

	const itemsService = new ItemsService(collection, {
		knex: context.database,
		schema: context.schema,
		accountability: context.accountability,
	});

	let result: unknown;

	try {
		result = await itemsService.readOne(item, { fields: [collectionInfo.primary] });
	} catch {
		throw forbidden();
	}

	if (!result) throw forbidden();
}
