export interface ShareRecord {
	id: string;
	name: string | null;
	collection: string;
	item: string;
	fields: string[] | string | null;
	password: string | null;
	date_start: string | Date | null;
	date_end: string | Date | null;
	max_uses: number | null;
	times_used: number | null;
	user_created: string | null;
	date_created: string | Date | null;
}

export interface ShareInfo {
	id: string;
	name: string | null;
	collection: string;
	password_required: boolean;
	date_start: string | null;
	date_end: string | null;
	max_uses: number | null;
	times_used: number;
	uses_left: number | null;
}
