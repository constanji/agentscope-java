import { javaRequest } from './auth';

export interface ChannelInfo {
	channelId: string;
	type?: string | null;
	dmScope: string | null;
	defaultAgentId: string | null;
	disabled?: boolean;
	started: boolean;
	lastError?: string | null;
}

export interface ChannelTypeSpec {
	type: string;
	label: string;
	transport: 'stream' | 'callback' | 'webhook' | string;
	callbackUrlTemplate?: string;
	hint?: string;
	fields: Array<{
		key: string;
		label: string;
		required: boolean;
		secret: boolean;
		inputType: string;
		advanced?: boolean;
		hint?: string;
	}>;
}

export interface ChannelDetail {
	channelId: string;
	type: string;
	dmScope: string | null;
	defaultAgentId: string | null;
	disabled: boolean;
	started: boolean;
	lastError?: string | null;
	properties?: Record<string, unknown>;
	bindings: Array<{
		agentId: string;
		peer?: string;
		sessionScope?: string;
	}>;
}

export const javaChannelApi = {
	list: () => javaRequest<ChannelInfo[]>('/api/channels'),
	listTypes: () => javaRequest<ChannelTypeSpec[]>('/api/channels/types'),
	get: (channelId: string) =>
		javaRequest<ChannelDetail>(`/api/channels/${encodeURIComponent(channelId)}`),
	enable: (channelId: string) =>
		javaRequest<void>(`/api/channels/${encodeURIComponent(channelId)}/enable`, {
			method: 'POST',
		}),
	disable: (channelId: string) =>
		javaRequest<void>(`/api/channels/${encodeURIComponent(channelId)}/disable`, {
			method: 'POST',
		}),
	delete: (channelId: string) =>
		javaRequest<void>(`/api/channels/${encodeURIComponent(channelId)}`, {
			method: 'DELETE',
		}),
};
