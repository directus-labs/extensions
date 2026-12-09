<script setup lang="ts">
import { useApi, useStores } from '@directus/extensions-sdk';
import { computed, ref, watch } from 'vue';
import { SHARES_COLLECTION, SHARES_ROUTE } from '../shared/constants.js';

interface Share {
	id: string;
	name: string | null;
	collection: string;
	item: string;
	fields: string[] | null;
	password: string | null;
	date_start: string | null;
	date_end: string | null;
	max_uses: number | null;
	times_used: number | null;
	date_created: string | null;
}

const props = withDefaults(
	defineProps<{
		collection: string;
		primaryKey?: string | number | null;
		defaultFields?: string[] | null;
		allowFieldSelection?: boolean;
	}>(),
	{
		primaryKey: null,
		defaultFields: null,
		allowFieldSelection: true,
	},
);

const api = useApi();
const { useNotificationsStore, useFieldsStore } = useStores();
const notificationsStore = useNotificationsStore();
const fieldsStore = useFieldsStore();

const shares = ref<Share[]>([]);
const loading = ref(false);
const saving = ref(false);
const error = ref<string | null>(null);
const notInstalled = ref(false);

const dialogOpen = ref(false);
const copiedId = ref<string | null>(null);
const confirmDelete = ref<string | null>(null);
const inviteFor = ref<Share | null>(null);
const inviteEmails = ref('');
const inviting = ref(false);

const form = ref({
	name: '',
	password: '',
	date_end: '',
	max_uses: null as number | null,
	fields: [] as string[],
});

const isNew = computed(() => !props.primaryKey || props.primaryKey === '+');

/** Every concrete field on the collection, minus the presentation-only ones. */
const availableFields = computed<{ field: string; name: string }[]>(() => {
	try {
		return (fieldsStore.getFieldsForCollection(props.collection) ?? [])
			.filter((field: any) => !field.meta?.hidden && field.type !== 'alias')
			.map((field: any) => ({ field: field.field, name: field.name ?? field.field }));
	} catch {
		return [];
	}
});

const baseUrl = computed(() => {
	const configured = (api.defaults.baseURL ?? '/').replace(/\/+$/, '');

	try {
		return new URL(configured || '/', window.location.origin).href.replace(/\/+$/, '');
	} catch {
		return `${window.location.origin}${configured}`;
	}
});

function linkFor(share: Share): string {
	return `${baseUrl.value}/${SHARES_ROUTE}/${share.id}`;
}

async function load() {
	if (isNew.value) return;

	loading.value = true;
	error.value = null;

	try {
		const response = await api.get(`/items/${SHARES_COLLECTION}`, {
			params: {
				filter: {
					collection: { _eq: props.collection },
					item: { _eq: String(props.primaryKey) },
				},
				sort: '-date_created',
				fields: ['id', 'name', 'fields', 'password', 'date_start', 'date_end', 'max_uses', 'times_used', 'date_created'],
				limit: 100,
			},
		});

		shares.value = response.data.data ?? [];
		notInstalled.value = false;
	} catch (requestError: any) {
		const status = requestError?.response?.status;

		if (status === 403 || status === 404) {
			// Either the collection hasn't been created yet, or this role simply can't see shares.
			notInstalled.value = status === 404;
			shares.value = [];
		} else {
			error.value = requestError?.response?.data?.errors?.[0]?.message ?? 'Could not load shares.';
		}
	} finally {
		loading.value = false;
	}
}

function openDialog() {
	form.value = {
		name: '',
		password: '',
		date_end: '',
		max_uses: null,
		fields: [...(props.defaultFields ?? [])],
	};

	dialogOpen.value = true;
}

async function create() {
	saving.value = true;
	error.value = null;

	try {
		const payload: Record<string, unknown> = {
			name: form.value.name || null,
			collection: props.collection,
			item: String(props.primaryKey),
			fields: form.value.fields.length > 0 ? form.value.fields : null,
			password: form.value.password || null,
			date_end: form.value.date_end ? new Date(form.value.date_end).toISOString() : null,
			max_uses: form.value.max_uses ?? null,
		};

		const response = await api.post(`/items/${SHARES_COLLECTION}`, payload);

		dialogOpen.value = false;

		const created = response.data.data as Share;
		shares.value = [created, ...shares.value];

		await copy(created);
	} catch (requestError: any) {
		error.value = requestError?.response?.data?.errors?.[0]?.message ?? 'Could not create the share link.';
	} finally {
		saving.value = false;
	}
}

async function remove(share: Share) {
	try {
		await api.delete(`/items/${SHARES_COLLECTION}/${share.id}`);
		shares.value = shares.value.filter((entry) => entry.id !== share.id);
		confirmDelete.value = null;
	} catch (requestError: any) {
		error.value = requestError?.response?.data?.errors?.[0]?.message ?? 'Could not revoke the share link.';
	}
}

async function copy(share: Share) {
	const link = linkFor(share);

	try {
		await navigator.clipboard.writeText(link);
		copiedId.value = share.id;
		setTimeout(() => (copiedId.value = null), 2000);
	} catch {
		notificationsStore.add({ title: 'Copy failed', text: link, type: 'warning', persist: true });
	}
}

async function sendInvite() {
	const share = inviteFor.value;
	if (!share) return;

	const emails = inviteEmails.value
		.split(/[,;\s]+/)
		.map((entry) => entry.trim())
		.filter(Boolean);

	if (emails.length === 0) return;

	inviting.value = true;
	error.value = null;

	try {
		const response = await api.post(`/${SHARES_ROUTE}/${share.id}/invite`, { emails });

		inviteFor.value = null;
		inviteEmails.value = '';

		notificationsStore.add({
			title: `Link sent to ${response.data.data.sent} recipient${response.data.data.sent === 1 ? '' : 's'}`,
			type: 'success',
		});
	} catch (requestError: any) {
		error.value = requestError?.response?.data?.errors?.[0]?.message ?? 'Could not send the invite.';
	} finally {
		inviting.value = false;
	}
}

function statusOf(share: Share): { label: string; tone: 'ok' | 'warn' | 'dead' } {
	if (share.date_end && new Date(share.date_end).getTime() < Date.now()) {
		return { label: 'Expired', tone: 'dead' };
	}

	if (share.max_uses !== null && (share.times_used ?? 0) >= share.max_uses) {
		return { label: 'Used up', tone: 'dead' };
	}

	if (share.max_uses !== null) {
		const left = share.max_uses - (share.times_used ?? 0);
		return { label: `${left} use${left === 1 ? '' : 's'} left`, tone: left <= 2 ? 'warn' : 'ok' };
	}

	if (share.date_end) {
		return { label: `Until ${new Date(share.date_end).toLocaleDateString()}`, tone: 'ok' };
	}

	return { label: 'Active', tone: 'ok' };
}

function toggleField(field: string) {
	const index = form.value.fields.indexOf(field);
	if (index === -1) form.value.fields.push(field);
	else form.value.fields.splice(index, 1);
}

watch(() => [props.collection, props.primaryKey], load, { immediate: true });
</script>

<template>
	<div class="share-manager">
		<div class="head">
			<div class="title">
				<v-icon name="share" small />
				<span>Share links</span>
			</div>
			<v-button v-if="!isNew" x-small secondary :disabled="notInstalled" @click="openDialog">
				<v-icon name="add" x-small />
				<span>New link</span>
			</v-button>
		</div>

		<v-notice v-if="isNew" type="info">Save this item before creating a share link.</v-notice>

		<v-notice v-else-if="notInstalled" type="warning">
			The <code>shares</code> collection doesn't exist yet. Restart Directus so the shares extension can create it.
		</v-notice>

		<v-notice v-else-if="error" type="danger">{{ error }}</v-notice>

		<div v-else-if="loading" class="loading">
			<v-progress-circular indeterminate small />
		</div>

		<p v-else-if="shares.length === 0" class="empty">
			No share links yet. Create one to let someone view this item without a Directus account.
		</p>

		<ul v-else class="list">
			<li v-for="share in shares" :key="share.id" class="row">
				<div class="info">
					<div class="name">
						{{ share.name || 'Untitled link' }}
						<v-icon v-if="share.password" name="lock" x-small class="lock" />
					</div>
					<div class="meta">
						<span class="status" :class="statusOf(share).tone">{{ statusOf(share).label }}</span>
						<span class="sep">·</span>
						<span>{{ share.times_used ?? 0 }} view{{ (share.times_used ?? 0) === 1 ? '' : 's' }}</span>
					</div>
				</div>

				<div class="actions">
					<v-button x-small secondary :disabled="copiedId === share.id" @click="copy(share)">
						{{ copiedId === share.id ? 'Copied' : 'Copy link' }}
					</v-button>
					<v-button x-small secondary @click="inviteFor = share">Email</v-button>
					<v-button x-small secondary kind="danger" @click="confirmDelete = share.id">Revoke</v-button>
				</div>
			</li>
		</ul>

		<v-dialog :model-value="dialogOpen" @esc="dialogOpen = false" @update:model-value="dialogOpen = $event">
			<v-card>
				<v-card-title>New share link</v-card-title>

				<v-card-text>
					<div class="form">
						<div class="row-field">
							<label for="share-name">Name</label>
							<v-input id="share-name" v-model="form.name" placeholder="What is this link for?" />
						</div>

						<div class="row-field">
							<label for="share-password">Password</label>
							<v-input
								id="share-password"
								v-model="form.password"
								type="password"
								placeholder="Leave blank for passwordless access"
								autocomplete="new-password"
							/>
						</div>

						<div class="split">
							<div class="row-field">
								<label for="share-expiry">Expires</label>
								<input id="share-expiry" v-model="form.date_end" class="native" type="datetime-local" />
							</div>

							<div class="row-field">
								<label for="share-uses">Max uses</label>
								<v-input id="share-uses" v-model="form.max_uses" type="number" placeholder="Unlimited" :min="1" />
							</div>
						</div>

						<div v-if="allowFieldSelection && availableFields.length > 0" class="row-field">
							<label>Fields to expose</label>
							<p class="hint">Nothing selected means every field on this item.</p>
							<div class="fields">
								<button
									v-for="field in availableFields"
									:key="field.field"
									type="button"
									class="chip"
									:class="{ on: form.fields.includes(field.field) }"
									@click="toggleField(field.field)"
								>
									{{ field.name }}
								</button>
							</div>
						</div>
					</div>
				</v-card-text>

				<v-card-actions>
					<v-button secondary @click="dialogOpen = false">Cancel</v-button>
					<v-button :loading="saving" @click="create">Create &amp; copy link</v-button>
				</v-card-actions>
			</v-card>
		</v-dialog>

		<v-dialog
			:model-value="inviteFor !== null"
			@esc="inviteFor = null"
			@update:model-value="inviteFor = $event ? inviteFor : null"
		>
			<v-card>
				<v-card-title>Email this link</v-card-title>
				<v-card-text>
					<div class="row-field">
						<label for="share-emails">Recipients</label>
						<p class="hint">Separate addresses with commas. The email contains the link itself, so only send it to people who should have access.</p>
						<v-input id="share-emails" v-model="inviteEmails" placeholder="someone@example.com, other@example.com" />
					</div>
				</v-card-text>
				<v-card-actions>
					<v-button secondary @click="inviteFor = null">Cancel</v-button>
					<v-button :loading="inviting" :disabled="inviteEmails.trim().length === 0" @click="sendInvite">Send</v-button>
				</v-card-actions>
			</v-card>
		</v-dialog>

		<v-dialog
			:model-value="confirmDelete !== null"
			@esc="confirmDelete = null"
			@update:model-value="confirmDelete = $event ? confirmDelete : null"
		>
			<v-card>
				<v-card-title>Revoke this link?</v-card-title>
				<v-card-text>Anyone holding the link will immediately lose access. This can't be undone.</v-card-text>
				<v-card-actions>
					<v-button secondary @click="confirmDelete = null">Cancel</v-button>
					<v-button
						kind="danger"
						@click="remove(shares.find((entry) => entry.id === confirmDelete)!)"
					>
						Revoke
					</v-button>
				</v-card-actions>
			</v-card>
		</v-dialog>
	</div>
</template>

<style scoped>
.share-manager {
	--gap: 8px;
}

.head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	margin-bottom: 10px;
}

.title {
	display: flex;
	align-items: center;
	gap: 6px;
	font-weight: 600;
	color: var(--theme--foreground-accent, var(--foreground-normal-alt));
}

.loading {
	display: flex;
	justify-content: center;
	padding: 16px 0;
}

.empty {
	margin: 0;
	color: var(--theme--foreground-subdued, var(--foreground-subdued));
	font-style: italic;
}

.list {
	list-style: none;
	margin: 0;
	padding: 0;
	display: flex;
	flex-direction: column;
	gap: var(--gap);
}

.row {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 10px 12px;
	border: var(--theme--border-width, 2px) solid var(--theme--border-color-subdued, var(--border-subdued));
	border-radius: var(--theme--border-radius, 6px);
	background: var(--theme--background-subdued, var(--background-subdued));
}

.info {
	min-width: 0;
	flex: 1;
}

.name {
	display: flex;
	align-items: center;
	gap: 6px;
	font-weight: 600;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}

.lock {
	color: var(--theme--foreground-subdued, var(--foreground-subdued));
}

.meta {
	display: flex;
	align-items: center;
	gap: 6px;
	font-size: 12px;
	color: var(--theme--foreground-subdued, var(--foreground-subdued));
}

.status.warn {
	color: var(--theme--warning, var(--warning));
}

.status.dead {
	color: var(--theme--danger, var(--danger));
}

.actions {
	display: flex;
	gap: 6px;
	flex: none;
}

.form {
	display: flex;
	flex-direction: column;
	gap: 16px;
}

.split {
	display: grid;
	grid-template-columns: 1fr 1fr;
	gap: 12px;
}

.row-field label {
	display: block;
	margin-bottom: 6px;
	font-weight: 600;
	font-size: 14px;
}

.hint {
	margin: 0 0 8px;
	font-size: 12px;
	color: var(--theme--foreground-subdued, var(--foreground-subdued));
}

.native {
	width: 100%;
	height: var(--theme--form--field--input--height, 60px);
	padding: 0 12px;
	font-family: inherit;
	font-size: 14px;
	color: var(--theme--form--field--input--foreground, var(--foreground-normal));
	background: var(--theme--form--field--input--background, var(--background-page));
	border: var(--theme--border-width, 2px) solid var(--theme--form--field--input--border-color, var(--border-normal));
	border-radius: var(--theme--border-radius, 6px);
}

.native:focus {
	border-color: var(--theme--form--field--input--border-color-focus, var(--primary));
	outline: 0;
}

.fields {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	max-height: 220px;
	overflow-y: auto;
}

.chip {
	padding: 4px 10px;
	font: inherit;
	font-size: 13px;
	color: var(--theme--foreground, var(--foreground-normal));
	background: var(--theme--background-subdued, var(--background-subdued));
	border: var(--theme--border-width, 2px) solid var(--theme--border-color-subdued, var(--border-subdued));
	border-radius: 99px;
	cursor: pointer;
}

.chip.on {
	color: var(--theme--primary, var(--primary));
	border-color: var(--theme--primary, var(--primary));
	background: var(--theme--primary-background, var(--primary-alt));
}
</style>
