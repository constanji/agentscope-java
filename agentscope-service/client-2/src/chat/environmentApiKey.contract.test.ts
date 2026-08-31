import { describe, expect, it } from 'vitest';

/**
 * Contract note: Go create/rotate return Environment DTO + `apiKey`.
 * Frontend must not expect `{ key }` / `{ environmentId, key }`.
 */
describe('environment apiKey contract', () => {
	it('documents create/rotate shape', () => {
		const createResponse = {
			id: 'env_1',
			name: 'local',
			type: 'local',
			apiKey: 'ek_once',
			createdAt: 1,
			updatedAt: 1,
		};
		const rotateResponse = {
			...createResponse,
			apiKey: 'ek_rotated',
		};
		expect(createResponse.apiKey).toBeTruthy();
		expect(rotateResponse.apiKey).toBeTruthy();
		expect('key' in rotateResponse).toBe(false);
	});
});
