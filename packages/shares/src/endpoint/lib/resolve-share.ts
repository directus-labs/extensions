import type { Knex } from 'knex';
import { SHARES_COLLECTION } from '../../shared/constants.js';
import type { ShareRecord } from '../../shared/types.js';

export type ShareState =
	| { status: 'ok'; share: ShareRecord }
	| { status: 'not_found' }
	| { status: 'not_started'; share: ShareRecord }
	| { status: 'expired'; share: ShareRecord }
	| { status: 'used_up'; share: ShareRecord };

function toDate(value: string | Date | null): Date | null {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Load a share and work out whether it may be used right now.
 *
 * The reason for the refusal is kept rather than collapsed into a 404: "this link expired" is a
 * far more useful thing to show a recipient than "not found", and none of it leaks anything about
 * the item behind the link.
 */
export async function resolveShare(knex: Knex, id: string): Promise<ShareState> {
	const share: ShareRecord | undefined = await knex
		.select(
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
		)
		.from(SHARES_COLLECTION)
		.where('id', id)
		.first();

	if (!share) return { status: 'not_found' };

	const now = Date.now();

	const start = toDate(share.date_start);
	if (start && start.getTime() > now) return { status: 'not_started', share };

	const end = toDate(share.date_end);
	if (end && end.getTime() < now) return { status: 'expired', share };

	if (share.max_uses !== null && (share.times_used ?? 0) >= share.max_uses) {
		return { status: 'used_up', share };
	}

	return { status: 'ok', share };
}

/** Field paths the link is allowed to expose. */
export function shareFields(share: ShareRecord): string[] {
	const raw = share.fields;

	let parsed: unknown = raw;

	if (typeof raw === 'string') {
		try {
			parsed = JSON.parse(raw);
		} catch {
			parsed = raw
				.split(',')
				.map((entry) => entry.trim())
				.filter(Boolean);
		}
	}

	// Trimmed and re-checked here as well as on write: a row could have been put in the table by a
	// migration or by hand, and a blank path would otherwise reach the query builder.
	const fields = Array.isArray(parsed)
		? parsed
				.filter((field): field is string => typeof field === 'string')
				.map((field) => field.trim())
				.filter((field) => field.length > 0)
		: [];

	// `*` is the item's own columns only. Related records come back as keys rather than expanded
	// objects, so the default never reaches past the item that was explicitly shared.
	return fields.length > 0 ? fields : ['*'];
}

export async function countUse(knex: Knex, id: string): Promise<void> {
	await knex(SHARES_COLLECTION).where('id', id).increment('times_used', 1);
}
