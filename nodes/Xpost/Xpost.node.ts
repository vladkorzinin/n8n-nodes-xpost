import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	NodeApiError,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import {
	accountLookup,
	PLATFORM_NAMES,
	postWithDeliveries,
	simplifyPost,
	toInstant,
	uploadBinary,
	xpostRequest,
} from './GenericFunctions';

const postOnly = (operation: string[]) => ({ show: { resource: ['post'], operation } });

export class Xpost implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'xpost',
		name: 'xpost',
		icon: { light: 'file:../../icons/xpost.svg', dark: 'file:../../icons/xpost.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Post and schedule to X, Instagram, LinkedIn, Facebook, TikTok, YouTube, Threads, Bluesky and Pinterest',
		defaults: { name: 'xpost' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'xpostApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Post', value: 'post' },
					{ name: 'Account', value: 'account' },
				],
				default: 'post',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['post'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description: 'Post now, schedule, queue or save a draft on your connected accounts',
						action: 'Create post',
					},
					{
						name: 'Delete',
						value: 'delete',
						description: 'Delete a post that has not gone out yet',
						action: 'Delete post',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get a post with its delivery on each account',
						action: 'Get post',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get recent posts, optionally by status or scheduled time',
						action: 'Get many posts',
					},
					{
						name: 'Get Metrics',
						value: 'getMetrics',
						description: 'Get views, likes, comments and shares of a published post',
						action: 'Get post metrics',
					},
				],
				default: 'create',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get the social accounts connected to your xpost project',
						action: 'Get many accounts',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Account Names or IDs',
				name: 'accounts',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				required: true,
				default: [],
				displayOptions: postOnly(['create']),
				description:
					'Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Caption',
				name: 'caption',
				type: 'string',
				typeOptions: { rows: 4 },
				default: '',
				displayOptions: postOnly(['create']),
				placeholder: 'e.g. Our spring collection is live!',
				description:
					'The text of the post, sent to every account you picked. Only an Instagram or Facebook story can go without one.',
			},
			{
				displayName: 'When to Post',
				name: 'when',
				type: 'options',
				default: 'now',
				displayOptions: postOnly(['create']),
				options: [
					{ name: 'Now', value: 'now', description: 'Publish right away' },
					{ name: 'At a Set Time', value: 'atTime', description: 'Publish at the time you pick' },
					{
						name: 'Next Queue Slot',
						value: 'nextSlot',
						description: 'Publish in the next free slot of your xpost posting schedule',
					},
					{ name: 'Save as Draft', value: 'draft', description: 'Keep it in xpost without publishing' },
				],
			},
			{
				displayName: 'Scheduled Time',
				name: 'scheduledAt',
				type: 'dateTime',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['atTime'] } },
				description: 'When the post goes out. Read in the time zone of this workflow.',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: postOnly(['create']),
				options: [
					{
						displayName: 'Alt Text',
						name: 'altText',
						type: 'string',
						default: '',
						description:
							'Describes the attached pictures for people using screen readers. Used on X and Bluesky.',
					},
					{
						displayName: 'Input Binary Fields',
						name: 'binaryProperties',
						type: 'string',
						default: '',
						placeholder: 'e.g. data, data2',
						description:
							'Names of the binary fields on the input item that hold pictures, videos or a PDF to attach, separated by commas, in the order they should appear',
					},
					{
						displayName: 'Media URLs',
						name: 'mediaUrls',
						type: 'string',
						default: '',
						placeholder: 'e.g. https://example.com/photo.jpg',
						description:
							'Public https links to pictures or videos, separated by commas. Attached after any binary files.',
					},
					{
						displayName: 'Per-Network Options (JSON)',
						name: 'platformConfigurations',
						type: 'json',
						default: '{}',
						description:
							'Settings per network, e.g. {"instagram": {"placement": "stories"}, "x": {"first_comment": "Link below"}}. The full list is in the xpost API reference under GET /posting-rules.',
					},
				],
			},
			{
				displayName: 'Post',
				name: 'postId',
				type: 'resourceLocator',
				required: true,
				default: { mode: 'list', value: '' },
				displayOptions: postOnly(['get', 'delete', 'getMetrics']),
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: { searchListMethod: 'searchPosts', searchable: true },
					},
					{
						displayName: 'ID',
						name: 'id',
						type: 'string',
						placeholder: 'e.g. 0d9e6a1c-5b7e-4c39-9a41-2f8f3e6b1a20',
					},
				],
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				displayOptions: postOnly(['get', 'getAll']),
				description: 'Whether to return a simplified version of the response instead of the raw data',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1, maxValue: 100 },
				default: 50,
				displayOptions: postOnly(['getAll']),
				description: 'Max number of results to return',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add filter',
				default: {},
				displayOptions: postOnly(['getAll']),
				options: [
					{
						displayName: 'Status',
						name: 'status',
						type: 'multiOptions',
						default: [],
						options: [
							{ name: 'Draft', value: 'draft' },
							{ name: 'Failed', value: 'failed' },
							{ name: 'Partly Posted', value: 'partial' },
							{ name: 'Posted', value: 'posted' },
							{ name: 'Publishing', value: 'processing' },
							{ name: 'Rejected', value: 'rejected' },
							{ name: 'Scheduled', value: 'scheduled' },
							{ name: 'Waiting for Approval', value: 'pending_approval' },
						],
						description: 'Only posts in these states',
					},
					{
						displayName: 'Scheduled From',
						name: 'from',
						type: 'dateTime',
						default: '',
						description: 'Only posts scheduled at or after this time. Drafts, which have no time, are left out.',
					},
					{
						displayName: 'Scheduled To',
						name: 'to',
						type: 'dateTime',
						default: '',
						description: 'Only posts scheduled at or before this time',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const response = await xpostRequest.call(this, 'GET', '/social-accounts');
				return ((response.data as IDataObject[]) ?? []).map((account) => ({
					name: `${PLATFORM_NAMES[account.platform as string] ?? account.platform} — ${account.username}${
						account.status === 'active' ? '' : ' (needs reconnecting)'
					}`,
					value: (account.ref ?? account.id) as string,
				}));
			},
		},
		listSearch: {
			async searchPosts(this: ILoadOptionsFunctions, filter?: string): Promise<INodeListSearchResult> {
				const response = await xpostRequest.call(this, 'GET', '/posts', { qs: { limit: 100 } });
				const needle = (filter ?? '').toLowerCase();
				const results = ((response.data as IDataObject[]) ?? [])
					.filter((post) => !needle || String(post.caption ?? '').toLowerCase().includes(needle))
					.map((post) => {
						const caption = String(post.caption ?? '(no caption)').replace(/\s+/g, ' ').trim();
						return {
							name: `${caption.length > 60 ? `${caption.slice(0, 59)}…` : caption} · ${post.status}`,
							value: post.id as string,
						};
					});
				return { results };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;
		let accounts: Map<string, IDataObject> | undefined;

		for (let i = 0; i < items.length; i++) {
			try {
				if (resource === 'account') {
					const response = await xpostRequest.call(this, 'GET', '/social-accounts', { itemIndex: i });
					for (const account of (response.data as IDataObject[]) ?? []) {
						returnData.push({
							json: {
								id: account.id,
								ref: account.ref ?? account.id,
								platform: account.platform,
								platform_name: PLATFORM_NAMES[account.platform as string] ?? account.platform,
								username: account.username,
								status: account.status,
								needs_reconnect: account.status !== 'active',
							},
							pairedItem: { item: i },
						});
					}
					continue;
				}

				if (operation === 'create') {
					const body = await buildCreateBody.call(this, i);
					const created = await xpostRequest.call(this, 'POST', '/posts', { body, itemIndex: i });
					returnData.push({
						json: {
							id: created.id,
							status: created.status,
							scheduled_at: created.scheduled_at ?? null,
							publishes: created.publishes ?? null,
							timezone: created.timezone ?? null,
							message: created.message ?? null,
							preview_url: created.preview_url ?? created.approval_url ?? null,
							needs_approval: created.status === 'pending_approval',
							media_ids: body.media_ids ?? [],
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'getAll') {
					const limit = this.getNodeParameter('limit', i) as number;
					const simplify = this.getNodeParameter('simplify', i) as boolean;
					const filters = this.getNodeParameter('filters', i) as IDataObject;
					const qs: IDataObject = { limit };
					if (Array.isArray(filters.status) && filters.status.length > 0) qs.status = filters.status.join(',');
					if (filters.from) qs.from = toInstant(String(filters.from), this.getTimezone()).toISOString();
					if (filters.to) qs.to = toInstant(String(filters.to), this.getTimezone()).toISOString();
					const response = await xpostRequest.call(this, 'GET', '/posts', { qs, itemIndex: i });
					for (const post of (response.data as IDataObject[]) ?? []) {
						returnData.push({ json: simplify ? simplifyPost(post) : post, pairedItem: { item: i } });
					}
					continue;
				}

				const postId = this.getNodeParameter('postId', i, '', { extractValue: true }) as string;

				if (operation === 'get') {
					const simplify = this.getNodeParameter('simplify', i) as boolean;
					if (!simplify) {
						const raw = await xpostRequest.call(this, 'GET', '/post-results', {
							qs: { post_id: postId },
							itemIndex: i,
						});
						returnData.push({ json: raw, pairedItem: { item: i } });
						continue;
					}
					accounts ??= await accountLookup.call(this);
					returnData.push({
						json: await postWithDeliveries.call(this, postId, accounts),
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'delete') {
					const result = await xpostRequest.call(this, 'DELETE', `/posts/${encodeURIComponent(postId)}`, {
						itemIndex: i,
					});
					returnData.push({
						json: {
							deleted: result.deleted === true,
							unscheduled: result.unscheduled === true,
							post_id: postId,
							status: result.status ?? null,
							message: result.message ?? null,
						},
						pairedItem: { item: i },
					});
					continue;
				}

				if (operation === 'getMetrics') {
					const response = await xpostRequest.call(this, 'GET', '/metrics', {
						qs: { post_id: postId },
						itemIndex: i,
					});
					for (const row of (response.data as IDataObject[]) ?? []) {
						returnData.push({
							json: {
								platform: row.platform,
								username: row.username ?? null,
								post_url: row.platform_url ?? null,
								posted_at: row.posted_at ?? null,
								views: row.views ?? null,
								likes: row.likes ?? null,
								comments: row.comments ?? null,
								shares: row.shares ?? null,
								reach: row.reach ?? null,
								saves: row.saves ?? null,
								engagement: row.engagement ?? null,
							},
							pairedItem: { item: i },
						});
					}
					continue;
				}

				throw new NodeOperationError(this.getNode(), `The operation '${operation}' is not supported`, {
					itemIndex: i,
				});
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, {
					itemIndex: i,
					description: (error as NodeApiError).description ?? undefined,
				});
			}
		}

		return [returnData];
	}
}

async function buildCreateBody(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const accounts = this.getNodeParameter('accounts', i) as string[];
	const caption = this.getNodeParameter('caption', i) as string;
	const when = this.getNodeParameter('when', i) as string;
	const options = this.getNodeParameter('options', i) as IDataObject;
	const altText = (options.altText as string | undefined) ?? '';

	const mediaIds: string[] = [];
	const binaryNames = String(options.binaryProperties ?? '')
		.split(',')
		.map((name) => name.trim())
		.filter(Boolean);
	for (const name of binaryNames) {
		mediaIds.push(await uploadBinary.call(this, i, name, altText));
	}
	const urls = String(options.mediaUrls ?? '')
		.split(',')
		.map((url) => url.trim())
		.filter(Boolean);
	for (const url of urls) {
		const stored = await xpostRequest.call(this, 'POST', '/media', {
			body: { url, ...(altText ? { alt_text: altText } : {}) },
			itemIndex: i,
		});
		mediaIds.push(stored.id as string);
	}

	const body: IDataObject = { social_accounts: accounts };
	if (caption) body.caption = caption;
	if (mediaIds.length > 0) body.media_ids = mediaIds;
	if (when === 'atTime') {
		const scheduledAt = this.getNodeParameter('scheduledAt', i) as string;
		const instant = toInstant(String(scheduledAt), this.getTimezone());
		if (!scheduledAt || Number.isNaN(instant.getTime())) {
			throw new NodeOperationError(this.getNode(), "Pick a 'Scheduled Time', or choose another 'When to Post'", {
				itemIndex: i,
			});
		}
		body.scheduled_at = instant.toISOString();
	}
	if (when === 'nextSlot') body.scheduled_at = 'next_slot';
	if (when === 'draft') body.is_draft = true;
	const perNetwork = options.platformConfigurations;
	if (perNetwork !== undefined && perNetwork !== '' && perNetwork !== '{}') {
		try {
			body.platform_configurations = typeof perNetwork === 'string' ? JSON.parse(perNetwork) : perNetwork;
		} catch {
			throw new NodeOperationError(this.getNode(), "'Per-Network Options (JSON)' is not valid JSON", {
				itemIndex: i,
				description: 'Check the brackets and quotes, e.g. {"instagram": {"placement": "stories"}}',
			});
		}
	}
	return body;
}
