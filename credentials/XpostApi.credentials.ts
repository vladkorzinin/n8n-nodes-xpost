import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class XpostApi implements ICredentialType {
	name = 'xpostApi';

	displayName = 'Xpost API';

	icon: Icon = { light: 'file:../icons/xpost.svg', dark: 'file:../icons/xpost.dark.svg' };

	documentationUrl = 'https://github.com/vladkorzinin/n8n-nodes-xpost?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'In xpost, open AI agents (https://xpost.to/app/agent), create a key under Keys and paste it here. It is shown only once.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://xpost.to/api/v1',
			url: '/project',
			method: 'GET',
		},
	};
}
