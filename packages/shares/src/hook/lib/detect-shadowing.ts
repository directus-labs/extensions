import { SHARES_ROUTE } from '../../shared/constants.js';

/**
 * Is something already mounted on the route this extension serves from?
 *
 * On a Directus that still ships the built-in shares feature, its router is mounted before any
 * extension's and wins every request — the extension would look installed but never serve a link.
 *
 * Only layers mounted *at a path* count. Extension endpoints themselves are reached through a
 * single catch-all `app.use(router)`, whose pattern matches every path; Express marks those with
 * `fast_slash`, and skipping them is what keeps this from reporting our own router as the culprit.
 */
export function isRouteShadowed(stack: unknown, route = SHARES_ROUTE): boolean {
	if (!Array.isArray(stack)) return false;

	return stack.some((layer: any) => {
		if (layer?.name !== 'router') return false;

		const regexp = layer?.regexp;

		if (!regexp || typeof regexp.test !== 'function') return false;
		if (regexp.fast_slash === true) return false;

		return regexp.test(`/${route}`);
	});
}
