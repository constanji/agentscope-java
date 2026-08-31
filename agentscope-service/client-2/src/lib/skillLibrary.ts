import {
	ApiError,
	javaAgentApi,
	javaAgentSkillApi,
	javaWorkspaceApi,
	type JavaAgent,
	type SkillRef,
	type WorkspaceSummary,
} from '@web/api';

/** Stable name for the per-user skill library workspace (Python `/skill` analogue). */
export const SKILL_LIBRARY_NAME = '__skill_library__';

export type SkillPurgeFailure = { agent: JavaAgent; error: unknown };

export type SkillPurgeResult = {
	cleaned: JavaAgent[];
	failed: SkillPurgeFailure[];
	/** Agents still listing this skill after purge (bind and/or disk). */
	remaining: JavaAgent[];
};

export type PurgeAgentSkillOptions = {
	/**
	 * Agents known to still hold a disk copy (e.g. previous `remaining`).
	 * Retried even when `skills[]` no longer references the library skill.
	 */
	orphanAgents?: JavaAgent[];
};

/** Thrown when file sync fails and filesystem compensation also failed. */
export class WorkspaceSkillSyncError extends Error {
	readonly causeError: unknown;
	readonly repairErrors: unknown[];

	constructor(causeError: unknown, repairErrors: unknown[]) {
		const causeMsg =
			causeError instanceof Error ? causeError.message : String(causeError);
		super(
			repairErrors.length > 0
				? `技能工作区同步失败，且自动修复未完成：${causeMsg}`
				: causeMsg,
		);
		this.name = 'WorkspaceSkillSyncError';
		this.causeError = causeError;
		this.repairErrors = repairErrors;
	}

	get workspaceRepairNeeded(): boolean {
		return this.repairErrors.length > 0;
	}
}

/**
 * Resolve (or create) the current user's personal skill library.
 * Skills live here first; binding to an Agent is a separate step.
 */
export async function getOrCreateSkillLibrary(): Promise<WorkspaceSummary> {
	const list = await javaWorkspaceApi.list().catch(() => [] as WorkspaceSummary[]);
	const existing =
		list.find((ws) => ws.name === SKILL_LIBRARY_NAME) ??
		list.find((ws) => ws.name === '我的技能库') ??
		null;
	if (existing) return existing;
	return javaWorkspaceApi.create({
		name: SKILL_LIBRARY_NAME,
		description: 'Personal skill library (marketplace installs & uploads)',
	});
}

export function skillRefKey(ref: SkillRef): string {
	const name = ref.name || ref.id || '';
	return ref.workspaceId ? `${ref.workspaceId}::${name}` : name;
}

export function skillRefName(ref: SkillRef): string {
	return ref.name || ref.id || '';
}

/** Formal bind ref from the personal skill library. */
export function librarySkillRef(libraryId: string, skillName: string): SkillRef {
	return {
		type: 'workspace',
		workspaceId: libraryId,
		name: skillName,
		id: skillName,
	};
}

function isNotFound(error: unknown): boolean {
	return error instanceof ApiError && error.status === 404;
}

export function formatSkillPurgeError(error: unknown): string {
	if (error instanceof ApiError) return error.message || `HTTP ${error.status}`;
	if (error instanceof Error) return error.message;
	return String(error);
}

export function formatWorkspaceSyncError(error: unknown): string {
	if (error instanceof WorkspaceSkillSyncError) {
		const repairs = error.repairErrors.map(formatSkillPurgeError).join('；');
		return error.workspaceRepairNeeded
			? `${error.message}${repairs ? `（修复错误：${repairs}）` : ''}。工作区需要手动修复。`
			: error.message;
	}
	return formatSkillPurgeError(error);
}

/**
 * Copy a library skill onto the agent workspace disk so the data-plane can
 * enable it by name, while keeping `workspaceId` provenance on the Agent DTO.
 * Throws on failure — callers must treat materialize as part of bind commit.
 */
export async function materializeLibrarySkillOnAgent(
	agentId: string,
	libraryId: string,
	skillName: string,
): Promise<void> {
	const detail = await javaWorkspaceApi.getSkill(libraryId, skillName);
	await javaAgentSkillApi.put(agentId, skillName, {
		markdown: detail.markdown,
		resources: detail.resources,
	});
}

async function deleteAgentWorkspaceSkill(agentId: string, skillName: string): Promise<void> {
	try {
		await javaAgentSkillApi.delete(agentId, skillName);
	} catch (error) {
		if (isNotFound(error)) return;
		throw error;
	}
}

async function agentHasWorkspaceSkill(agentId: string, skillName: string): Promise<boolean> {
	try {
		await javaAgentSkillApi.get(agentId, skillName);
		return true;
	} catch (error) {
		if (isNotFound(error)) return false;
		// Treat probe failures as "maybe present" so purge/retry still attempts delete.
		return true;
	}
}

/**
 * Materialize library-backed refs. On partial failure, deletes already-written
 * copies before rethrowing so create/edit does not leave orphan disk skills.
 */
export async function materializeLibrarySkillsOnAgent(
	agentId: string,
	skills: SkillRef[],
): Promise<string[]> {
	const materialized: string[] = [];
	try {
		for (const ref of skills) {
			const name = skillRefName(ref);
			const libraryId = ref.workspaceId;
			if (!name || !libraryId) continue;
			await materializeLibrarySkillOnAgent(agentId, libraryId, name);
			materialized.push(name);
		}
		return materialized;
	} catch (error) {
		const repairErrors: unknown[] = [];
		for (const name of materialized) {
			try {
				await deleteAgentWorkspaceSkill(agentId, name);
			} catch (repairError) {
				repairErrors.push(repairError);
			}
		}
		if (repairErrors.length > 0) {
			throw new WorkspaceSkillSyncError(error, repairErrors);
		}
		throw error;
	}
}

/** Remove materialized skill files that are no longer in `skills[]`. */
export async function dematerializeRemovedSkills(
	agentId: string,
	previous: SkillRef[],
	next: SkillRef[],
): Promise<void> {
	const nextKeys = new Set(next.map(skillRefKey));
	const removedNames = new Set<string>();
	for (const ref of previous) {
		if (nextKeys.has(skillRefKey(ref))) continue;
		const name = skillRefName(ref);
		if (name) removedNames.add(name);
	}
	for (const name of removedNames) {
		await deleteAgentWorkspaceSkill(agentId, name);
	}
}

/**
 * Sync agent workspace files to match `next` skills relative to `previous`.
 * On failure, compensates disk (rematerialize removed, delete added) before throw.
 */
export async function syncAgentSkillFiles(
	agentId: string,
	previous: SkillRef[],
	next: SkillRef[],
): Promise<void> {
	const prevKeys = new Set(previous.map(skillRefKey));
	const nextKeys = new Set(next.map(skillRefKey));
	const added = next.filter((ref) => !prevKeys.has(skillRefKey(ref)));
	const removed = previous.filter((ref) => !nextKeys.has(skillRefKey(ref)));

	const materializedAdded: string[] = [];
	const deletedRemoved: SkillRef[] = [];

	try {
		for (const ref of added) {
			const name = skillRefName(ref);
			const libraryId = ref.workspaceId;
			if (!name || !libraryId) continue;
			await materializeLibrarySkillOnAgent(agentId, libraryId, name);
			materializedAdded.push(name);
		}
		for (const ref of removed) {
			const name = skillRefName(ref);
			if (!name) continue;
			await deleteAgentWorkspaceSkill(agentId, name);
			deletedRemoved.push(ref);
		}
	} catch (error) {
		const repairErrors: unknown[] = [];
		for (const ref of deletedRemoved) {
			const name = skillRefName(ref);
			const libraryId = ref.workspaceId;
			if (!name || !libraryId) continue;
			try {
				await materializeLibrarySkillOnAgent(agentId, libraryId, name);
			} catch (repairError) {
				repairErrors.push(repairError);
			}
		}
		for (const name of materializedAdded) {
			try {
				await deleteAgentWorkspaceSkill(agentId, name);
			} catch (repairError) {
				repairErrors.push(repairError);
			}
		}
		if (repairErrors.length > 0) {
			throw new WorkspaceSkillSyncError(error, repairErrors);
		}
		throw error;
	}
}

/** Restore `skills[]` using a fresh version (handles concurrent edits). */
export async function rollbackAgentSkillRefs(
	agentId: string,
	skills: SkillRef[],
): Promise<JavaAgent | null> {
	try {
		const fresh = await javaAgentApi.get(agentId);
		if (fresh.version == null) return null;
		return await javaAgentApi.update(agentId, {
			version: fresh.version,
			name: fresh.name,
			skills,
		});
	} catch {
		return null;
	}
}

function refMatchesSkill(ref: SkillRef, libraryId: string, skillName: string): boolean {
	const name = skillRefName(ref);
	if (name !== skillName) return false;
	if (!ref.workspaceId) return true; // legacy name-only binds
	return ref.workspaceId === libraryId;
}

/**
 * Drop matching `skills[]` binds and delete materialized copies.
 *
 * Order per agent: delete disk first, then unbind — so a failed unbind still
 * leaves a retryable bind, not an unbound orphan disk.
 *
 * Retry: pass `orphanAgents` from previous `remaining` so agents with no bind
 * but leftover disk copies still get `delete` attempted.
 */
export async function purgeAgentSkillBindings(
	libraryId: string,
	skillName: string,
	options?: PurgeAgentSkillOptions,
): Promise<SkillPurgeResult> {
	const listed = await javaAgentApi.list().catch(() => [] as JavaAgent[]);
	const byId = new Map(listed.map((a) => [a.id, a]));
	for (const orphan of options?.orphanAgents ?? []) {
		if (!byId.has(orphan.id)) byId.set(orphan.id, orphan);
	}
	const agents = [...byId.values()];
	const orphanIds = new Set((options?.orphanAgents ?? []).map((a) => a.id));
	const cleaned: JavaAgent[] = [];
	const failed: SkillPurgeFailure[] = [];
	const touched: JavaAgent[] = [];

	for (const agent of agents) {
		const skills = agent.skills ?? [];
		const hadBind = skills.some((ref) => refMatchesSkill(ref, libraryId, skillName));
		const forcedOrphan = orphanIds.has(agent.id);

		if (!hadBind && !forcedOrphan) continue;

		if (!hadBind && forcedOrphan) {
			const hasDisk = await agentHasWorkspaceSkill(agent.id, skillName);
			if (!hasDisk) {
				cleaned.push(agent);
				touched.push(agent);
				continue;
			}
		}

		touched.push(agent);

		try {
			// Disk first: failed unbind remains retryable via hadBind.
			await deleteAgentWorkspaceSkill(agent.id, skillName);

			if (hadBind) {
				if (agent.version == null) {
					failed.push({
						agent,
						error: new Error(`专家「${agent.name}」缺少 version，无法解除绑定`),
					});
					continue;
				}
				const next = skills.filter((ref) => !refMatchesSkill(ref, libraryId, skillName));
				const updated = await javaAgentApi.update(agent.id, {
					version: agent.version,
					name: agent.name,
					skills: next,
				});
				cleaned.push(updated);
			} else {
				cleaned.push(agent);
			}
		} catch (error) {
			failed.push({ agent, error });
		}
	}

	const remaining = await verifySkillPurgeRemaining(libraryId, skillName, touched);
	return { cleaned, failed, remaining };
}

/**
 * Re-check purge candidates: still listed in `skills[]`, or disk copy still present.
 */
export async function verifySkillPurgeRemaining(
	libraryId: string,
	skillName: string,
	candidates: JavaAgent[],
): Promise<JavaAgent[]> {
	if (candidates.length === 0) return [];
	const candidateIds = new Set(candidates.map((a) => a.id));
	const freshList = await javaAgentApi.list().catch(() => candidates);
	const holding: JavaAgent[] = [];

	for (const agent of freshList) {
		if (!candidateIds.has(agent.id)) continue;
		const bound = (agent.skills ?? []).some((ref) =>
			refMatchesSkill(ref, libraryId, skillName),
		);
		if (bound) {
			holding.push(agent);
			continue;
		}
		if (await agentHasWorkspaceSkill(agent.id, skillName)) {
			holding.push(agent);
		}
	}
	return holding;
}

/** Agents that currently reference a library skill (including legacy name-only). */
export async function findAgentsBoundToSkill(
	libraryId: string,
	skillName: string,
): Promise<JavaAgent[]> {
	const agents = await javaAgentApi.list().catch(() => [] as JavaAgent[]);
	return agents.filter((agent) =>
		(agent.skills ?? []).some((ref) => refMatchesSkill(ref, libraryId, skillName)),
	);
}
