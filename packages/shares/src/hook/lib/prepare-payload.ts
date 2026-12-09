import { CONCEALED } from '../../shared/constants.js';
import { hashPassword, isHashed } from '../../shared/password.js';

/**
 * Normalise a share payload arriving through the regular items API.
 *
 * This runs on every write, never behind a "did the extension finish booting" flag: Directus
 * re-imports extensions without re-firing init hooks, so a flag set at boot would silently stop
 * gating writes after the first reload — and a password that doesn't get hashed is stored in clear.
 */
export async function preparePayload(payload: Record<string, any>, isCreate: boolean): Promise<void> {
	// `times_used` is maintained by the endpoint straight against the database, so it is never
	// writable through the API — otherwise a link's usage limit could simply be reset.
	delete payload['times_used'];

	if (!isCreate) delete payload['user_created'];

	if ('password' in payload) {
		const password = payload['password'];

		if (password === null || password === '' || typeof password !== 'string') {
			payload['password'] = null;
		} else if (isCreate) {
			// On create every value is a new password, including one that happens to look like a
			// concealed value or like one of our own hashes. Hashing unconditionally is what keeps a
			// password of `**********` from quietly becoming no password at all.
			payload['password'] = await hashPassword(password);
		} else if (password === CONCEALED) {
			// The `conceal` special reads back as a row of asterisks. Getting that value back on an
			// update means the field wasn't touched, so the stored hash is left alone.
			delete payload['password'];
		} else if (!isHashed(password)) {
			payload['password'] = await hashPassword(password);
		}
	}

	if ('fields' in payload) {
		const fields = payload['fields'];

		if (typeof fields === 'string') {
			payload['fields'] = fields
				.split(',')
				.map((entry) => entry.trim())
				.filter(Boolean);
		}

		if (Array.isArray(payload['fields'])) {
			const cleaned = payload['fields']
				.filter((entry: unknown): entry is string => typeof entry === 'string')
				.map((entry: string) => entry.trim())
				.filter((entry: string) => entry.length > 0);

			payload['fields'] = cleaned.length > 0 ? cleaned : null;
		} else {
			payload['fields'] = null;
		}
	}
}
