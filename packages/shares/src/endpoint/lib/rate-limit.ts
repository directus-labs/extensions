import { AUTH_ATTEMPT_LIMIT, AUTH_ATTEMPT_WINDOW_MS } from '../../shared/constants.js';

const attempts = new Map<string, number[]>();

let lastSweep = Date.now();

function sweep(now: number) {
	if (now - lastSweep < AUTH_ATTEMPT_WINDOW_MS) return;
	lastSweep = now;

	for (const [key, times] of attempts) {
		const kept = times.filter((time) => now - time < AUTH_ATTEMPT_WINDOW_MS);
		if (kept.length === 0) attempts.delete(key);
		else attempts.set(key, kept);
	}
}

/**
 * Throttle password guesses per IP and share.
 *
 * Share passwords tend to be short and shared out of band, so an unthrottled endpoint is a free
 * oracle. This is in-memory and therefore per-process — it slows down guessing rather than making
 * it impossible, which is the right trade for something that must not add a Redis dependency.
 */
export function tooManyAttempts(key: string): boolean {
	const now = Date.now();
	sweep(now);

	const times = (attempts.get(key) ?? []).filter((time) => now - time < AUTH_ATTEMPT_WINDOW_MS);

	return times.length >= AUTH_ATTEMPT_LIMIT;
}

export function recordAttempt(key: string): void {
	const now = Date.now();
	const times = (attempts.get(key) ?? []).filter((time) => now - time < AUTH_ATTEMPT_WINDOW_MS);

	times.push(now);
	attempts.set(key, times);
}

export function clearAttempts(key: string): void {
	attempts.delete(key);
}
