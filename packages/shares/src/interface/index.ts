import { defineInterface } from '@directus/extensions-sdk';
import ShareManager from './share-manager.vue';

export default defineInterface({
	id: 'share-manager',
	name: 'Shares',
	icon: 'share',
	description: 'Create and revoke public links to this item.',
	component: ShareManager,
	hideLabel: true,
	hideLoader: true,
	types: ['alias'],
	localTypes: ['presentation'],
	group: 'presentation',
	options: [
		{
			field: 'defaultFields',
			name: 'Default fields',
			type: 'json',
			meta: {
				interface: 'tags',
				width: 'full',
				note: 'Pre-selects these field paths when a new link is created. Leave empty to offer every field on the item.',
				options: { placeholder: 'e.g. title, body, author.first_name' },
			},
		},
		{
			field: 'allowFieldSelection',
			name: 'Let editors choose fields',
			type: 'boolean',
			schema: { default_value: true },
			meta: {
				interface: 'boolean',
				width: 'half',
				note: 'Turn off to always use the default fields above.',
			},
		},
	],
});
