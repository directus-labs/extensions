/** Collection the extension stores its share records in. */
export const SHARES_COLLECTION = 'shares';

/**
 * Route the endpoint is mounted on.
 *
 * Deliberately not `shares`: a Directus that still ships the built-in feature mounts its own
 * `/shares` router before any extension's, so it would answer every request and the extension would
 * never run — and core's handler reads with the caller's accountability, so an anonymous visitor
 * gets a FORBIDDEN that looks like it came from here. `/share` is free on every version, which also
 * lets this run side by side with the built-in feature while you migrate off it.
 */
export const SHARES_ROUTE = 'share';

/** Cookie that carries the share session. Scoped per share via the cookie `path`. */
export const SESSION_COOKIE_NAME = 'directus_share_session';

/** How long a share session stays valid once granted. */
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

/** Value the `conceal` special returns on read — never treat it as a new password. */
export const CONCEALED = '**********';

/** Max password attempts per IP + share within the window below. */
export const AUTH_ATTEMPT_LIMIT = 10;
export const AUTH_ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

/** Upper bounds for the asset proxy, so a share link can't be used to burn CPU. */
export const MAX_ASSET_DIMENSION = 4000;

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
