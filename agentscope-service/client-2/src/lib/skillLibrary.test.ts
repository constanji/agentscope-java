import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
	listAgents,
	getAgent,
	updateAgent,
	getAgentSkill,
	deleteAgentSkill,
	putAgentSkill,
	getWorkspaceSkill,
} = vi.hoisted(() => ({
	listAgents: vi.fn(),
	getAgent: vi.fn(),
	updateAgent: vi.fn(),
	getAgentSkill: vi.fn(),
	deleteAgentSkill: vi.fn(),
	putAgentSkill: vi.fn(),
	getWorkspaceSkill: vi.fn(),
}));

vi.mock('@web/api', () => ({
	ApiError: class ApiError extends Error {
		status: number;
		constructor(status: number, message: string) {
			super(message);
			this.status = status;
			this.name = 'ApiError';
		}
	},
	javaAgentApi: {
		list: (...args: unknown[]) => listAgents(...args),
		get: (...args: unknown[]) => getAgent(...args),
		update: (...args: unknown[]) => updateAgent(...args),
	},
	javaAgentSkillApi: {
		get: (...args: unknown[]) => getAgentSkill(...args),
		delete: (...args: unknown[]) => deleteAgentSkill(...args),
		put: (...args: unknown[]) => putAgentSkill(...args),
	},
	javaWorkspaceApi: {
		getSkill: (...args: unknown[]) => getWorkspaceSkill(...args),
		list: vi.fn(),
		create: vi.fn(),
	},
}));

import { ApiError } from '@web/api';
import {
	dematerializeRemovedSkills,
	materializeLibrarySkillsOnAgent,
	purgeAgentSkillBindings,
	skillRefKey,
	syncAgentSkillFiles,
	WorkspaceSkillSyncError,
} from './skillLibrary';

describe('skillLibrary', () => {
	beforeEach(() => {
		listAgents.mockReset();
		getAgent.mockReset();
		updateAgent.mockReset();
		getAgentSkill.mockReset();
		deleteAgentSkill.mockReset();
		putAgentSkill.mockReset();
		getWorkspaceSkill.mockReset();
	});

	it('skillRefKey includes workspaceId when present', () => {
		expect(skillRefKey({ type: 'workspace', name: 'foo', workspaceId: 'lib-1' })).toBe(
			'lib-1::foo',
		);
		expect(skillRefKey({ type: 'workspace', name: 'foo' })).toBe('foo');
	});

	it('purge deletes disk before unbind', async () => {
		const agent = {
			id: 'a1',
			name: '专家甲',
			version: 3,
			skills: [{ type: 'workspace' as const, name: 'foo', workspaceId: 'lib-1' }],
		};
		const order: string[] = [];
		listAgents.mockResolvedValueOnce([agent]).mockResolvedValueOnce([
			{ ...agent, skills: [], version: 4 },
		]);
		deleteAgentSkill.mockImplementation(async () => {
			order.push('delete');
		});
		updateAgent.mockImplementation(async () => {
			order.push('unbind');
			return { ...agent, skills: [], version: 4 };
		});
		getAgentSkill.mockRejectedValue(new ApiError(404, 'Not found'));

		const result = await purgeAgentSkillBindings('lib-1', 'foo');
		expect(order).toEqual(['delete', 'unbind']);
		expect(result.cleaned).toHaveLength(1);
		expect(result.remaining).toHaveLength(0);
	});

	it('retry with orphanAgents deletes leftover disk after prior unbind', async () => {
		const unbound = {
			id: 'a1',
			name: '专家甲',
			version: 4,
			skills: [] as { type: 'workspace'; name: string; workspaceId: string }[],
		};
		listAgents.mockResolvedValue([unbound]);
		getAgentSkill
			.mockResolvedValueOnce({ name: 'foo', markdown: '# foo', resources: {} })
			.mockRejectedValueOnce(new ApiError(404, 'Not found'));
		deleteAgentSkill.mockResolvedValue(undefined);

		const result = await purgeAgentSkillBindings('lib-1', 'foo', {
			orphanAgents: [unbound],
		});

		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'foo');
		expect(updateAgent).not.toHaveBeenCalled();
		expect(result.cleaned).toHaveLength(1);
		expect(result.failed).toHaveLength(0);
		expect(result.remaining).toHaveLength(0);
	});

	it('purge keeps bind when disk delete fails so retry can continue', async () => {
		const agent = {
			id: 'a1',
			name: '专家甲',
			version: 1,
			skills: [{ type: 'workspace' as const, name: 'foo', workspaceId: 'lib-1' }],
		};
		listAgents.mockResolvedValue([agent]);
		deleteAgentSkill.mockRejectedValue(new Error('disk locked'));
		getAgentSkill.mockResolvedValue({ name: 'foo', markdown: '#', resources: {} });

		const result = await purgeAgentSkillBindings('lib-1', 'foo');

		expect(updateAgent).not.toHaveBeenCalled();
		expect(result.failed).toHaveLength(1);
		expect(result.remaining).toHaveLength(1);
		expect(result.remaining[0]?.skills).toHaveLength(1);
	});

	it('purge cleans two agents with the same skill name independently', async () => {
		const a1 = {
			id: 'a1',
			name: '甲',
			version: 1,
			skills: [{ type: 'workspace' as const, name: 'foo', workspaceId: 'lib-1' }],
		};
		const a2 = {
			id: 'a2',
			name: '乙',
			version: 2,
			skills: [{ type: 'workspace' as const, name: 'foo', workspaceId: 'lib-1' }],
		};
		listAgents
			.mockResolvedValueOnce([a1, a2])
			.mockResolvedValueOnce([
				{ ...a1, skills: [], version: 2 },
				{ ...a2, skills: [], version: 3 },
			]);
		deleteAgentSkill.mockResolvedValue(undefined);
		updateAgent
			.mockResolvedValueOnce({ ...a1, skills: [], version: 2 })
			.mockResolvedValueOnce({ ...a2, skills: [], version: 3 });
		getAgentSkill.mockRejectedValue(new ApiError(404, 'Not found'));

		const result = await purgeAgentSkillBindings('lib-1', 'foo');
		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'foo');
		expect(deleteAgentSkill).toHaveBeenCalledWith('a2', 'foo');
		expect(result.cleaned).toHaveLength(2);
		expect(result.remaining).toHaveLength(0);
	});

	it('materializeLibrarySkillsOnAgent cleans partial files on failure', async () => {
		getWorkspaceSkill.mockResolvedValue({
			name: 'skill',
			markdown: '# x',
			resources: {},
		});
		putAgentSkill
			.mockResolvedValueOnce({})
			.mockRejectedValueOnce(new Error('second failed'));
		deleteAgentSkill.mockResolvedValue(undefined);

		await expect(
			materializeLibrarySkillsOnAgent('a1', [
				{ type: 'workspace', name: 'one', workspaceId: 'lib-1' },
				{ type: 'workspace', name: 'two', workspaceId: 'lib-1' },
			]),
		).rejects.toThrow('second failed');

		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'one');
		expect(deleteAgentSkill).not.toHaveBeenCalledWith('a1', 'two');
	});

	it('syncAgentSkillFiles deletes newly added skill when dematerialize fails', async () => {
		getWorkspaceSkill.mockResolvedValue({
			name: 'skill',
			markdown: '# body',
			resources: {},
		});
		putAgentSkill.mockResolvedValue({});
		deleteAgentSkill
			.mockRejectedValueOnce(new Error('cannot delete old'))
			.mockResolvedValueOnce(undefined);

		await expect(
			syncAgentSkillFiles(
				'a1',
				[{ type: 'workspace', name: 'old', workspaceId: 'lib-1' }],
				[{ type: 'workspace', name: 'new', workspaceId: 'lib-1' }],
			),
		).rejects.toThrow('cannot delete old');

		expect(putAgentSkill).toHaveBeenCalledWith('a1', 'new', expect.any(Object));
		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'new');
	});

	it('syncAgentSkillFiles rematerializes already-deleted skill when later delete fails', async () => {
		getWorkspaceSkill.mockResolvedValue({
			name: 'skill',
			markdown: '# old',
			resources: {},
		});
		putAgentSkill.mockResolvedValue({});
		deleteAgentSkill
			.mockResolvedValueOnce(undefined)
			.mockRejectedValueOnce(new Error('delete old2 failed'));

		await expect(
			syncAgentSkillFiles(
				'a1',
				[
					{ type: 'workspace', name: 'old1', workspaceId: 'lib-1' },
					{ type: 'workspace', name: 'old2', workspaceId: 'lib-1' },
				],
				[{ type: 'workspace', name: 'new', workspaceId: 'lib-1' }],
			),
		).rejects.toThrow('delete old2 failed');

		expect(putAgentSkill).toHaveBeenCalledWith('a1', 'old1', expect.any(Object));
		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'new');
	});

	it('syncAgentSkillFiles throws WorkspaceSkillSyncError when compensation fails', async () => {
		getWorkspaceSkill.mockResolvedValue({ name: 'n', markdown: '#', resources: {} });
		putAgentSkill.mockResolvedValue({});
		deleteAgentSkill
			.mockRejectedValueOnce(new Error('cannot delete old'))
			.mockRejectedValueOnce(new Error('cannot remove new'));

		await expect(
			syncAgentSkillFiles(
				'a1',
				[{ type: 'workspace', name: 'old', workspaceId: 'lib-1' }],
				[{ type: 'workspace', name: 'new', workspaceId: 'lib-1' }],
			),
		).rejects.toBeInstanceOf(WorkspaceSkillSyncError);
	});

	it('dematerializeRemovedSkills deletes only removed names', async () => {
		deleteAgentSkill.mockResolvedValue(undefined);
		await dematerializeRemovedSkills(
			'a1',
			[
				{ type: 'workspace', name: 'keep', workspaceId: 'lib-1' },
				{ type: 'workspace', name: 'drop', workspaceId: 'lib-1' },
			],
			[{ type: 'workspace', name: 'keep', workspaceId: 'lib-1' }],
		);
		expect(deleteAgentSkill).toHaveBeenCalledTimes(1);
		expect(deleteAgentSkill).toHaveBeenCalledWith('a1', 'drop');
	});
});
