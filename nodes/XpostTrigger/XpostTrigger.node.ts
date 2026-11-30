import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { accountLookup, postWithDeliveries, xpostRequest } from '../Xpost/GenericFunctions';

const STATUSES: Record<string, string[]> = {
	postPublished: ['posted', 'partial'],
	postFailed: ['failed', 'partial'],
};
const WINDOW = 100;
const REMEMBER = 500;

export class XpostTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'xpost Trigger',
		name: 'xpostTrigger',
		icon: { light: 'file:../../icons/xpost.svg', dark: 'file:../../icons/xpost.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts the workflow when an xpost post is published or fails',
		defaults: { name: 'xpost Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'xpostApi', required: true }],
		properties: [
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				required: true,
				default: 'postPublished',
				options: [
					{
						name: 'Post Published',
						value: 'postPublished',
						description: 'A post went out on all or some of its accounts, with the link to each',
					},
					{
						name: 'Post Failed',
						value: 'postFailed',
						description: 'A post could not go out on one or more accounts, with the reason for each',
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const event = this.getNodeParameter('event') as string;
		const statuses = STATUSES[event] ?? STATUSES.postPublished;
		const limit = this.getMode() === 'manual' ? 5 : WINDOW;
		const response = await xpostRequest.call(this, 'GET', '/posts', {
			qs: { status: statuses.join(','), limit },
		});
		const rows = (response.data as IDataObject[]) ?? [];

		if (this.getMode() === 'manual') {
			if (rows.length === 0) return null;
			return [await withDeliveries.call(this, rows.slice(0, 1))];
		}

		const staticData = this.getWorkflowStaticData('node');
		const key = `seen_${event}`;
		const seen = staticData[key] as string[] | undefined;
		if (seen === undefined) {
			staticData[key] = rows.map((row) => row.id as string);
			return null;
		}
		const fresh = rows.filter((row) => !seen.includes(row.id as string));
		staticData[key] = [...fresh.map((row) => row.id as string), ...seen].slice(0, REMEMBER);
		if (fresh.length === 0) return null;
		return [await withDeliveries.call(this, fresh.reverse())];
	}
}

async function withDeliveries(this: IPollFunctions, rows: IDataObject[]): Promise<INodeExecutionData[]> {
	const accounts = await accountLookup.call(this);
	const out: INodeExecutionData[] = [];
	for (const row of rows) {
		out.push({ json: await postWithDeliveries.call(this, row.id as string, accounts, row) });
	}
	return out;
}
