import { describe, expect, it } from 'vitest';

import type { AgentCreateRequest } from '@web/api';

describe('agent create request contract', () => {
	it('allows tools on create so a second PUT is not required', () => {
		const body: AgentCreateRequest = {
			name: 'demo',
			tools: [{ name: 'shell', always_allow: true } as never],
			defaultVaultIds: [],
		};
		expect(body.name).toBe('demo');
		expect(body.tools?.length).toBe(1);
		// Update still requires name when used — create path must not rely on nameless PUT.
		expect('name' in body).toBe(true);
	});
});
