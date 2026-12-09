import { UUID_REGEX } from '../../shared/constants.js';

/** Matches `/assets/<uuid>` as it appears inside rich-text content stored by the editor. */
const EMBEDDED_ASSET_REGEX = /\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/gi;

/**
 * Gather every file id the shared payload actually refers to.
 *
 * The asset proxy serves files with elevated access, so it has to be told exactly which ones are in
 * scope. Anything reachable in the resolved payload is fair game — it is already part of what the
 * link shows — and nothing else is, which keeps a share link from turning into a read handle on the
 * whole file library.
 */
export function collectFileIds(payload: unknown, seen = new Set<string>(), depth = 0): Set<string> {
	if (depth > 10 || payload === null || payload === undefined) return seen;

	if (typeof payload === 'string') {
		if (UUID_REGEX.test(payload)) {
			seen.add(payload.toLowerCase());
		} else if (payload.length <= 2_000_000) {
			// Images dropped into a WYSIWYG field are stored as `/assets/<id>` URLs rather than as a
			// relation, so they have to be picked out of the markup as well or they'd 403 in the viewer.
			for (const match of payload.matchAll(EMBEDDED_ASSET_REGEX)) {
				seen.add(match[1]!.toLowerCase());
			}
		}

		return seen;
	}

	if (Array.isArray(payload)) {
		for (const entry of payload) collectFileIds(entry, seen, depth + 1);
		return seen;
	}

	if (typeof payload === 'object') {
		for (const value of Object.values(payload as Record<string, unknown>)) {
			collectFileIds(value, seen, depth + 1);
		}
	}

	return seen;
}
