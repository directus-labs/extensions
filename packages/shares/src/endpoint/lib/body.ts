import type { Request } from 'express';

/**
 * Read a small `application/x-www-form-urlencoded` body.
 *
 * Directus only installs a JSON body parser globally, and the viewer's password form is a plain
 * HTML form post. Parsing it here keeps the extension from bundling its own copy of express.
 */
export async function readForm(req: Request, limit = 8 * 1024): Promise<URLSearchParams> {
	if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
		return new URLSearchParams(req.body as Record<string, string>);
	}

	const chunks: Buffer[] = [];
	let size = 0;

	for await (const chunk of req) {
		const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
		size += buffer.length;

		if (size > limit) break;

		chunks.push(buffer);
	}

	return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}
