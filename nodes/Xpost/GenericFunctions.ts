import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const XPOST_API_URL = 'https://xpost.to/api/v1';

const DIRECT_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

export const PLATFORM_NAMES: Record<string, string> = {
	x: 'X',
	instagram: 'Instagram',
	facebook: 'Facebook',
	linkedin: 'LinkedIn',
	tiktok: 'TikTok',
	youtube: 'YouTube',
	threads: 'Threads',
	bluesky: 'Bluesky',
	pinterest: 'Pinterest',
};

export async function xpostRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: { body?: unknown; qs?: IDataObject; itemIndex?: number } = {},
): Promise<IDataObject> {
	const request: IHttpRequestOptions = {
		method,
		url: `${XPOST_API_URL}${path}`,
		json: true,
	};
	if (options.body !== undefined) request.body = options.body as IDataObject;
	if (options.qs !== undefined) request.qs = options.qs;
	try {
		return (await this.helpers.httpRequestWithAuthentication.call(this, 'xpostApi', request)) as IDataObject;
	} catch (error) {
		const message = readableMessage(error);
		const httpCode = String(
			(error as { httpCode?: string }).httpCode ??
				(error as { response?: { status?: number } }).response?.status ??
				'',
		);
		throw new NodeApiError(this.getNode(), { message, httpCode } as JsonObject, {
			message,
			httpCode: httpCode || undefined,
			itemIndex: options.itemIndex,
		});
	}
}

function readableMessage(error: unknown): string {
	const e = error as {
		httpCode?: string;
		message?: string;
		context?: { data?: unknown };
		cause?: { response?: { status?: number; data?: unknown } };
		response?: { status?: number; data?: unknown; body?: unknown };
	};
	const status = e.httpCode ?? e.response?.status ?? e.cause?.response?.status;
	const body = (e.context?.data ?? e.cause?.response?.data ?? e.response?.data ?? e.response?.body) as
		| IDataObject
		| undefined;
	if (String(status) === '401') {
		return 'xpost did not accept the API key. Create a new key in xpost under AI agents → Keys and update the credential.';
	}
	if (String(status) === '429') {
		return 'xpost is limiting requests from this key. Wait a minute and run the node again.';
	}
	const parts: string[] = [];
	if (body && typeof body === 'object') {
		for (const key of ['error', 'message', 'hint']) {
			const value = body[key];
			if (typeof value === 'string' && value.length > 0) parts.push(value);
		}
		if (Array.isArray(body.violations)) {
			for (const violation of body.violations as IDataObject[]) {
				if (typeof violation?.detail === 'string') parts.push(violation.detail);
			}
		}
	}
	if (parts.length > 0) return parts.join(' ');
	return e.message ?? 'xpost could not be reached.';
}

export async function uploadBinary(
	this: IExecuteFunctions,
	itemIndex: number,
	propertyName: string,
	altText: string,
): Promise<string> {
	const binary = this.helpers.assertBinaryData(itemIndex, propertyName);
	const buffer = await this.helpers.getBinaryDataBuffer(itemIndex, propertyName);
	const fileName = binary.fileName ?? `${propertyName}.${binary.fileExtension ?? 'bin'}`;
	if (buffer.length > MAX_UPLOAD_BYTES) {
		throw new NodeApiError(this.getNode(), {} as JsonObject, {
			message: `'${fileName}' is larger than 100 MB, the most xpost takes for one file`,
			description: 'Send a smaller file, or upload it somewhere public and use Media URLs instead.',
			itemIndex,
		});
	}
	const blob = new Blob([new Uint8Array(buffer)], { type: binary.mimeType });
	if (buffer.length <= DIRECT_UPLOAD_BYTES) {
		const form = new FormData();
		form.append('file', blob, fileName);
		if (altText) form.append('alt_text', altText);
		const stored = (await xpostRequest.call(
			this,
			'POST',
			'/media',
			{ body: form, itemIndex },
		)) as { id: string };
		return stored.id;
	}
	const slot = (await xpostRequest.call(
		this,
		'POST',
		'/media/ticket',
		{ itemIndex },
	)) as { ticket: string; url?: string; fields?: Record<string, string> };
	if (!slot.url || !slot.fields) {
		throw new NodeApiError(this.getNode(), {} as JsonObject, {
			message: `'${fileName}' is over 4 MB and this xpost server takes larger files only by link`,
			description: 'Upload the file somewhere public and put its link in Media URLs instead.',
			itemIndex,
		});
	}
	const form = new FormData();
	for (const [name, value] of Object.entries(slot.fields)) form.append(name, value);
	form.append('file', blob, fileName);
	await this.helpers.httpRequest({ method: 'POST', url: slot.url, body: form });
	const stored = (await xpostRequest.call(
		this,
		'POST',
		'/media',
		{ body: { ticket: slot.ticket, ...(altText ? { alt_text: altText } : {}) }, itemIndex },
	)) as { id: string };
	return stored.id;
}

export function simplifyPost(row: IDataObject): IDataObject {
	return {
		id: row.id,
		status: row.status,
		caption: row.caption ?? null,
		scheduled_at: row.scheduledAt ?? null,
		publishes: row.publishes ?? null,
		created_at: row.createdAt ?? null,
		written_by: row.authorType ?? null,
		media_count: Array.isArray(row.mediaIds) ? row.mediaIds.length : 0,
		taken_down: row.offPlatform === true || typeof row.offPlatform === 'string',
		approval_url: row.approval_url ?? null,
	};
}

export async function accountLookup(this: Context): Promise<Map<string, IDataObject>> {
	const response = await xpostRequest.call(this, 'GET', '/social-accounts');
	const accounts = (response.data as IDataObject[]) ?? [];
	return new Map(accounts.map((account) => [account.id as string, account]));
}

export function simplifyDelivery(row: IDataObject, accounts: Map<string, IDataObject>): IDataObject {
	const account = accounts.get(row.social_account_id as string);
	const offPlatform = Boolean(row.taken_down_at) || Boolean(row.off_platform);
	return {
		delivery_id: row.id,
		platform: row.platform ?? account?.platform ?? null,
		username: account?.username ?? null,
		status: row.status,
		post_url: offPlatform ? null : (row.platform_post_url ?? null),
		posted_at: row.posted_at ?? null,
		attempts: row.attempts ?? 0,
		error: row.plain_reason ?? row.error ?? null,
		error_code: row.error_code ?? null,
		note: row.note ?? null,
		taken_down_at: row.taken_down_at ?? null,
	};
}

export async function postWithDeliveries(
	this: Context,
	postId: string,
	accounts: Map<string, IDataObject>,
	post?: IDataObject,
): Promise<IDataObject> {
	const receipt = await xpostRequest.call(this, 'GET', '/post-results', { qs: { post_id: postId } });
	const deliveries = ((receipt.data as IDataObject[]) ?? []).map((row) => simplifyDelivery(row, accounts));
	return {
		...(post ? simplifyPost(post) : { id: receipt.post_id, status: receipt.post_status }),
		post_page_url: receipt.approval_url ?? null,
		post_urls: deliveries
			.map((delivery) => delivery.post_url)
			.filter((url) => typeof url === 'string')
			.join(', '),
		failed_platforms: deliveries
			.filter((delivery) => delivery.status === 'failed')
			.map((delivery) => delivery.platform ?? 'unknown')
			.join(', '),
		deliveries,
	};
}

export function toInstant(value: string, timeZone: string): Date {
	if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(value)) return new Date(value);
	const asUtc = new Date(`${value}Z`);
	if (Number.isNaN(asUtc.getTime())) return asUtc;
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone,
		hourCycle: 'h23',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
	}).formatToParts(asUtc);
	const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
	const wallAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
	return new Date(asUtc.getTime() - (wallAsUtc - asUtc.getTime()));
}
