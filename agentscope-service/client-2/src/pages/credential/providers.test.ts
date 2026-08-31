import { describe, expect, it } from 'vitest';

import { catalogModelsFor, inferProvider, PROVIDERS } from './providers';

describe('inferProvider', () => {
	it('maps dashscope type to DashScope API', () => {
		expect(inferProvider('dashscope', null).id).toBe('dashscope');
		expect(inferProvider('dashscope_credential').title).toBe('DashScope API');
	});

	it('groups openai_compatible by host', () => {
		expect(inferProvider('openai_compatible', 'https://api.deepseek.com').id).toBe(
			'deepseek',
		);
		expect(
			inferProvider('openai_compatible', 'https://api.moonshot.cn/v1').id,
		).toBe('moonshot');
		expect(inferProvider('openai_compatible', 'https://api.x.ai/v1').id).toBe('xai');
		expect(
			inferProvider('openai_compatible', 'http://127.0.0.1:11434/v1').id,
		).toBe('ollama');
	});

	it('falls back to OpenAI API for unknown compatible URLs', () => {
		expect(
			inferProvider('openai_compatible', 'https://gateway.internal/v1').id,
		).toBe('openai');
	});

	it('keeps Python factory registration order', () => {
		expect(PROVIDERS.map((p) => p.title)).toEqual([
			'Anthropic API',
			'DashScope API',
			'DeepSeek API',
			'Gemini API',
			'Moonshot API',
			'Ollama API',
			'OpenAI API',
			'xAI API',
		]);
	});

	it('lists Python SDK model names for DeepSeek', () => {
		const provider = inferProvider('openai_compatible', 'https://api.deepseek.com/v1');
		expect(catalogModelsFor(provider)).toEqual(
			expect.arrayContaining([
				'deepseek-chat',
				'deepseek-reasoner',
				'deepseek-v4-flash',
			]),
		);
	});
});
