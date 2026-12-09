import type { ApiExtensionContext } from '@directus/extensions';
import { SHARES_COLLECTION } from '../../shared/constants.js';

/** Fields the extension needs in order to work. Used both to create and to validate the collection. */
export const REQUIRED_FIELDS = [
	'id',
	'name',
	'collection',
	'item',
	'fields',
	'password',
	'date_start',
	'date_end',
	'max_uses',
	'times_used',
	'user_created',
	'date_created',
] as const;

function fieldDefinitions() {
	return [
		{
			field: 'id',
			type: 'uuid',
			meta: { hidden: true, readonly: true, interface: 'input', special: ['uuid'] },
			schema: { is_primary_key: true, has_auto_increment: false, is_nullable: false },
		},
		{
			field: 'name',
			type: 'string',
			meta: {
				interface: 'input',
				options: { placeholder: 'Public link' },
				note: 'Only shown to you, to tell your links apart.',
				width: 'full',
				sort: 1,
			},
			schema: {},
		},
		{
			field: 'collection',
			type: 'string',
			meta: { interface: 'input', readonly: true, hidden: true, width: 'half', sort: 2 },
			schema: { is_nullable: false },
		},
		{
			field: 'item',
			type: 'string',
			meta: { interface: 'input', readonly: true, hidden: true, width: 'half', sort: 3 },
			schema: { is_nullable: false },
		},
		{
			field: 'fields',
			type: 'json',
			meta: {
				interface: 'tags',
				special: ['cast-json'],
				note: 'Field paths the link exposes. Defaults to the item\u2019s own fields; add `author.name` style paths to pull in related data.',
				width: 'full',
				sort: 4,
			},
			schema: {},
		},
		{
			field: 'password',
			type: 'string',
			meta: {
				interface: 'input',
				special: ['conceal'],
				options: { masked: true, iconRight: 'lock' },
				note: 'Leave blank for passwordless access.',
				width: 'half',
				sort: 5,
			},
			schema: {},
		},
		{
			field: 'date_start',
			type: 'timestamp',
			meta: { interface: 'datetime', note: 'Leave blank for unlimited.', width: 'half', sort: 6 },
			schema: {},
		},
		{
			field: 'date_end',
			type: 'timestamp',
			meta: { interface: 'datetime', note: 'Leave blank for unlimited.', width: 'half', sort: 7 },
			schema: {},
		},
		{
			field: 'max_uses',
			type: 'integer',
			meta: { interface: 'input', note: 'Leave blank for unlimited.', width: 'half', sort: 8 },
			schema: {},
		},
		{
			field: 'times_used',
			type: 'integer',
			meta: { interface: 'input', readonly: true, width: 'half', sort: 9 },
			schema: { default_value: 0 },
		},
		{
			field: 'user_created',
			type: 'uuid',
			meta: {
				interface: 'select-dropdown-m2o',
				special: ['user-created'],
				display: 'user',
				readonly: true,
				width: 'half',
				sort: 10,
			},
			schema: {},
		},
		{
			field: 'date_created',
			type: 'timestamp',
			meta: {
				interface: 'datetime',
				special: ['date-created'],
				readonly: true,
				width: 'half',
				sort: 11,
			},
			schema: {},
		},
	];
}

/**
 * Create the `shares` collection on first boot.
 *
 * Shares live in a regular collection on purpose: who may create, read and revoke a link is then
 * governed by ordinary Directus policies instead of a second permission system of our own.
 */
export async function bootstrap({ services, getSchema, database, logger }: ApiExtensionContext): Promise<boolean> {
	const { CollectionsService, RelationsService } = services as any;

	const schema = await getSchema();

	const existing = schema.collections[SHARES_COLLECTION];

	if (existing) {
		const missing = REQUIRED_FIELDS.filter((field) => !(field in existing.fields));

		if (missing.length > 0) {
			logger.error(
				`[shares] A "${SHARES_COLLECTION}" collection already exists but is missing the field(s): ${missing.join(
					', ',
				)}. The shares extension will not serve links until this is resolved — rename the existing collection or add the missing fields.`,
			);

			return false;
		}

		return true;
	}

	const collectionsService = new CollectionsService({ knex: database, schema, accountability: null });

	await collectionsService.createOne({
		collection: SHARES_COLLECTION,
		fields: fieldDefinitions(),
		schema: {},
		meta: {
			icon: 'share',
			note: 'Public links to individual items, created by the Shares extension.',
			hidden: false,
			singleton: false,
			sort_field: null,
			archive_field: null,
			display_template: '{{name}}',
		},
	});

	const relationsService = new RelationsService({
		knex: database,
		schema: await getSchema({ bypassCache: true }),
		accountability: null,
	});

	await relationsService.createOne({
		collection: SHARES_COLLECTION,
		field: 'user_created',
		related_collection: 'directus_users',
		meta: { sort_field: null },
		schema: { on_delete: 'SET NULL' },
	});

	logger.info(`[shares] Created the "${SHARES_COLLECTION}" collection.`);

	return true;
}
