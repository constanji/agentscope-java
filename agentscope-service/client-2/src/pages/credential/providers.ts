import type { CredentialType } from '@web/api';

/**
 * Provider catalog aligned with Python AgentScope
 * `src/agentscope/credential/_factory.py` registration order.
 *
 * Java `/api/credentials` only accepts `dashscope` | `openai_compatible`.
 * The UI still lists Python providers; create/patch map onto those two types.
 */
export type ProviderId =
	| 'anthropic'
	| 'dashscope'
	| 'deepseek'
	| 'gemini'
	| 'moonshot'
	| 'ollama'
	| 'openai'
	| 'xai';

export interface ProviderPreset {
	id: ProviderId;
	/** Sidebar / dialog title, e.g. "DeepSeek API". */
	title: string;
	/** Python discriminator shown in the detail panel. */
	typeConst: string;
	apiType: CredentialType;
	defaultBaseUrl?: string;
	requiresSecret: boolean;
	showBaseUrl: boolean;
	baseUrlKey: 'base_url' | 'host' | 'api_host';
	baseUrlTitle: string;
	secretPlaceholder: string;
	namePlaceholder: string;
	matchHosts: string[];
}

/** Python SDK `_models/*.yaml` names — used when the live `/models` listing is unavailable. */
export const PROVIDER_CATALOG: Record<ProviderId, string[]> = {
	anthropic: [
		'claude-sonnet-5',
		'claude-sonnet-4-6',
		'claude-sonnet-4-5',
		'claude-opus-5',
		'claude-opus-4-8',
		'claude-opus-4-7',
		'claude-opus-4-6',
		'claude-opus-4-5',
		'claude-haiku-4-5',
		'claude-fable-5',
	],
	dashscope: [
		'qwen-plus',
		'qwen-flash',
		'qwen-long',
		'qwen3.8-max',
		'qwen3.7-plus',
		'qwen3.7-max',
		'qwen3.7-flash',
		'qwen3.6-plus',
		'qwen3.6-max-preview',
		'qwen3.6-flash',
		'qwen3.5-plus',
		'qwen3.5-omni-plus',
		'qwen3.5-flash',
		'glm-5.2',
		'deepseek-v4-pro',
	],
	deepseek: [
		'deepseek-chat',
		'deepseek-reasoner',
		'deepseek-v4-flash',
		'deepseek-v4-flash-vision-exp',
		'deepseek-v4-pro',
	],
	gemini: [
		'gemini-2.5-flash',
		'gemini-2.5-flash-lite',
		'gemini-2.5-pro',
		'gemini-3-flash-preview',
		'gemini-3.1-flash-lite',
		'gemini-3.1-pro-preview',
		'gemini-3.5-flash',
		'gemini-3.5-flash-lite',
		'gemini-3.6-flash',
	],
	moonshot: [
		'kimi-k2.5',
		'kimi-k2.6',
		'kimi-k2.7-code',
		'kimi-k2.7-code-highspeed',
		'kimi-k3',
		'moonshot-v1-8k',
		'moonshot-v1-32k',
		'moonshot-v1-128k',
	],
	ollama: ['qwen3.5-9b', 'qwen3-14b', 'llama4', 'deepseek-r1-14b'],
	openai: [
		'gpt-4o',
		'gpt-4o-mini',
		'gpt-4.1',
		'gpt-4.1-mini',
		'gpt-4.1-nano',
		'gpt-5.4',
		'gpt-5.5',
		'o3',
		'o4-mini',
	],
	xai: [
		'grok-3',
		'grok-3-mini',
		'grok-3-fast',
		'grok-4.3',
		'grok-4.5',
		'grok-build-0.1',
	],
};

export function catalogModelsFor(provider: ProviderPreset): string[] {
	return PROVIDER_CATALOG[provider.id] ?? [];
}

export const PROVIDERS: ProviderPreset[] = [
	{
		id: 'anthropic',
		title: 'Anthropic API',
		typeConst: 'anthropic_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://api.anthropic.com/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'Base Url',
		secretPlaceholder: 'The Anthropic API key',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['anthropic.com'],
	},
	{
		id: 'dashscope',
		title: 'DashScope API',
		typeConst: 'dashscope_credential',
		apiType: 'dashscope',
		defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'API Base URL',
		secretPlaceholder: 'The DashScope API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['dashscope.aliyuncs.com'],
	},
	{
		id: 'deepseek',
		title: 'DeepSeek API',
		typeConst: 'deepseek_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://api.deepseek.com/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'Base Url',
		secretPlaceholder: 'The DeepSeek API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['deepseek.com'],
	},
	{
		id: 'gemini',
		title: 'Gemini API',
		typeConst: 'gemini_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
		requiresSecret: true,
		showBaseUrl: false,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'Base Url',
		secretPlaceholder: 'The Google Gemini API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['generativelanguage.googleapis.com', 'googleapis.com'],
	},
	{
		id: 'moonshot',
		title: 'Moonshot API',
		typeConst: 'moonshot_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://api.moonshot.cn/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'Base Url',
		secretPlaceholder: 'The Moonshot AI API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['moonshot.cn', 'moonshot.ai'],
	},
	{
		id: 'ollama',
		title: 'Ollama API',
		typeConst: 'ollama_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'http://localhost:11434/v1',
		requiresSecret: false,
		showBaseUrl: true,
		baseUrlKey: 'host',
		baseUrlTitle: 'host',
		secretPlaceholder: '',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['localhost:11434', '127.0.0.1:11434', 'ollama'],
	},
	{
		id: 'openai',
		title: 'OpenAI API',
		typeConst: 'openai_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://api.openai.com/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'base_url',
		baseUrlTitle: 'Base Url',
		secretPlaceholder: 'The OpenAI API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['openai.com'],
	},
	{
		id: 'xai',
		title: 'xAI API',
		typeConst: 'xai_credential',
		apiType: 'openai_compatible',
		defaultBaseUrl: 'https://api.x.ai/v1',
		requiresSecret: true,
		showBaseUrl: true,
		baseUrlKey: 'api_host',
		baseUrlTitle: 'API Host',
		secretPlaceholder: 'The xAI API key.',
		namePlaceholder: 'User-facing display name for this credential.',
		matchHosts: ['x.ai'],
	},
];

export function providerById(id: string): ProviderPreset | undefined {
	return PROVIDERS.find((p) => p.id === id);
}

/** Map a stored Java credential onto a Python-facing provider for grouping. */
export function inferProvider(
	type: string,
	baseUrl?: string | null,
): ProviderPreset {
	if (type === 'dashscope' || type === 'dashscope_credential') {
		return PROVIDERS.find((p) => p.id === 'dashscope')!;
	}
	const byConst = PROVIDERS.find((p) => p.typeConst === type);
	if (byConst) return byConst;

	const haystack = (baseUrl ?? '').toLowerCase();
	if (haystack) {
		const matched = PROVIDERS.find(
			(p) => p.id !== 'openai' && p.matchHosts.some((host) => haystack.includes(host)),
		);
		if (matched) return matched;
	}
	return PROVIDERS.find((p) => p.id === 'openai')!;
}

export function displayBaseUrl(
	provider: ProviderPreset,
	stored?: string | null,
): string {
	return (stored ?? '').trim() || provider.defaultBaseUrl || '';
}
