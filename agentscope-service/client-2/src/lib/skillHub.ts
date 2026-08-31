import type { Marketplace, MarketplaceSkill, WorkspaceSkillInfo } from '@web/api';

import {
	defaultPublishStatus,
	type MarketplaceScope,
	type SkillHubCatalogItem,
	type SkillHubLibraryItem,
	type SkillInstalledFrom,
	type SkillOriginKind,
	type SkillPublishStatus,
	type SkillVisibility,
} from '@/lib/skillHubModel';

function asVisibility(value: unknown, fallback: SkillVisibility): SkillVisibility {
	if (value === 'private' || value === 'organization' || value === 'public') return value;
	return fallback;
}

function asPublishStatus(value: unknown, fallback: SkillPublishStatus): SkillPublishStatus {
	if (
		value === 'draft' ||
		value === 'pending_review' ||
		value === 'published' ||
		value === 'rejected' ||
		value === 'archived'
	) {
		return value;
	}
	return fallback;
}

function asMarketplaceScope(value: unknown): MarketplaceScope | null {
	if (value === 'public' || value === 'organization' || value === 'mine') return value;
	return null;
}

/**
 * Infer marketplace scope until CP returns `scope` / `ownerType` / `visibility`.
 * Heuristics are intentionally conservative: unknown → public discover source.
 */
export function resolveMarketplaceScope(market: Marketplace): MarketplaceScope {
	const explicit =
		asMarketplaceScope(market.scope) ??
		asMarketplaceScope(market.ownerType === 'organization' ? 'organization' : null) ??
		asMarketplaceScope(
			market.visibility === 'organization'
				? 'organization'
				: market.visibility === 'private'
					? 'mine'
					: market.visibility === 'public'
						? 'public'
						: null,
		);
	if (explicit) return explicit;

	const hay = `${market.name} ${JSON.stringify(market.config ?? {})}`.toLowerCase();
	if (
		hay.includes('组织') ||
		hay.includes('org') ||
		hay.includes('team') ||
		hay.includes('enterprise')
	) {
		return 'organization';
	}
	if (hay.includes('private') || hay.includes('个人') || hay.includes('mine')) {
		return 'mine';
	}
	return 'public';
}

export function resolveMarketplaceVisibility(market: Marketplace): SkillVisibility {
	if (market.visibility) return asVisibility(market.visibility, 'public');
	const scope = resolveMarketplaceScope(market);
	if (scope === 'organization') return 'organization';
	if (scope === 'mine') return 'private';
	return 'public';
}

function installedVersionMap(installed: WorkspaceSkillInfo[]): Map<string, string | undefined> {
	const map = new Map<string, string | undefined>();
	for (const skill of installed) {
		const key = skill.marketplace?.originalName || skill.name;
		map.set(key, skill.marketplace?.version ?? skill.version);
		map.set(skill.name, skill.marketplace?.version ?? skill.version);
	}
	return map;
}

export function toCatalogItem(
	market: Marketplace,
	skill: MarketplaceSkill,
	installed: WorkspaceSkillInfo[],
): SkillHubCatalogItem {
	const scope = resolveMarketplaceScope(market);
	const visibility = asVisibility(
		skill.visibility ?? market.visibility,
		resolveMarketplaceVisibility(market),
	);
	const versions = installedVersionMap(installed);
	const installedVersion = versions.get(skill.name);
	const installedInUserLibrary = versions.has(skill.name);
	const updateAvailable = Boolean(
		installedInUserLibrary &&
			skill.version &&
			installedVersion &&
			skill.version !== installedVersion,
	);

	return {
		marketplaceId: market.id,
		marketplaceName: market.name,
		marketplaceScope: scope,
		name: skill.name,
		description: skill.description,
		version: skill.version,
		tags: skill.tags ?? [],
		publisher: skill.author ?? skill.publisher ?? market.name,
		visibility,
		publishStatus: asPublishStatus(
			skill.publishStatus,
			defaultPublishStatus(visibility),
		),
		installs: skill.installs ?? skill.downloads,
		updatedAt: skill.updatedAt,
		installedInUserLibrary,
		installedVersion,
		updateAvailable,
		canInstallToUser: true,
		// Org library APIs are not wired yet — keep actions visible but disabled in UI.
		canInstallToOrganization: false,
		canRequestOrganization: scope === 'organization',
	};
}

function toInstalledFrom(skill: WorkspaceSkillInfo): SkillInstalledFrom | undefined {
	if (skill.origin !== 'marketplace' && !skill.installedFrom && !skill.marketplace) {
		return undefined;
	}
	const from = skill.installedFrom;
	return {
		marketplaceId: from?.marketplaceId ?? skill.marketplaceId,
		marketplaceName: from?.marketplaceName,
		skillName: from?.skillName ?? skill.marketplace?.originalName ?? skill.name,
		version: from?.version ?? skill.marketplace?.version ?? skill.version,
		publisher: from?.publisher ?? skill.publisher,
		visibility: from?.visibility,
		installedAt: from?.installedAt ?? skill.marketplace?.installedAt,
		installedBy: from?.installedBy,
	};
}

export function toLibraryItem(
	workspaceId: string,
	skill: WorkspaceSkillInfo,
	boundAgentNames: string[] = [],
): SkillHubLibraryItem {
	const origin: SkillOriginKind =
		skill.origin === 'marketplace' || skill.installedFrom ? 'marketplace_install' : 'upload';
	const installedFrom = toInstalledFrom(skill);
	return {
		scope: skill.libraryScope ?? 'user',
		workspaceId,
		dirName: skill.dirName || skill.name,
		name: skill.name,
		description: skill.description,
		origin,
		installedFrom,
		version: installedFrom?.version ?? skill.version,
		publisher: installedFrom?.publisher ?? skill.publisher,
		visibility: asVisibility(skill.visibility, origin === 'upload' ? 'private' : 'public'),
		boundAgentNames,
		resourceCount: skill.resourceCount ?? 0,
		hasScripts: Boolean(skill.hasScripts),
		hasReferences: Boolean(skill.hasReferences),
		canBind: true,
		canEdit: origin === 'upload',
		canDelete: true,
	};
}

export function filterCatalogByScope(
	items: SkillHubCatalogItem[],
	scope: MarketplaceScope | 'all',
): SkillHubCatalogItem[] {
	if (scope === 'all') return items;
	return items.filter((item) => item.marketplaceScope === scope);
}

export function filterLibraryByOrigin(
	items: SkillHubLibraryItem[],
	origin: SkillOriginKind | 'all',
): SkillHubLibraryItem[] {
	if (origin === 'all') return items;
	return items.filter((item) => item.origin === origin);
}
