/**
 * Build an error Directus will serialise as its own.
 *
 * `isDirectusError` only checks the shape (`name === 'DirectusError'` plus a code and status), so
 * matching it here keeps `@directus/errors` out of the bundle — importing it would leave the built
 * extension with an unresolvable runtime dependency.
 */
export function directusError(code: string, message: string, status: number): Error {
	const error = new Error(message) as Error & {
		code: string;
		status: number;
		extensions: Record<string, unknown>;
	};

	error.name = 'DirectusError';
	error.code = code.toUpperCase();
	error.status = status;
	error.extensions = {};

	return error;
}

export const forbidden = (message = `You don't have permission to share this item.`) =>
	directusError('FORBIDDEN', message, 403);

export const invalidPayload = (message: string) => directusError('INVALID_PAYLOAD', message, 400);
