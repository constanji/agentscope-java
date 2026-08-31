/**
 * SkillHub scope model (frozen contract).
 *
 * SkillHub = 个人库 + 组织市场 + 公共市场.
 * Marketplace catalog entries are NOT the same as installed library instances.
 * Agent SkillRef must only bind library instances (user / org), never raw catalog rows.
 *
 * Backend may not yet populate all fields; UI must still render via defaults/heuristics
 * so we do not collapse “market browse” into “I own this skill”.
 */

export type SkillVisibility = 'private' | 'organization' | 'public';
export type SkillLibraryScope = 'user' | 'organization';
export type SkillHubRole = 'owner' | 'admin' | 'editor' | 'viewer';
export type SkillPublishStatus =
	| 'draft'
	| 'pending_review'
	| 'published'
	| 'rejected'
	| 'archived';

/** Where a discoverable Marketplace itself lives. */
export type MarketplaceScope = 'public' | 'organization' | 'mine';

/** Install target for a catalog skill. */
export type SkillInstallTarget = 'user_library' | 'organization_library' | 'request_org';

export type SkillOriginKind = 'upload' | 'marketplace_install';

/** Provenance recorded on an installed library skill. */
export interface SkillInstalledFrom {
	marketplaceId?: string;
	marketplaceName?: string;
	skillName: string;
	version?: string;
	publisher?: string;
	visibility?: SkillVisibility;
	installedAt?: string;
	installedBy?: string;
}

/**
 * Catalog row in a Marketplace (not yet owned / not bindable).
 */
export interface SkillHubCatalogItem {
	marketplaceId: string;
	marketplaceName: string;
	marketplaceScope: MarketplaceScope;
	name: string;
	description?: string | null;
	version?: string;
	tags: string[];
	publisher?: string;
	visibility: SkillVisibility;
	publishStatus: SkillPublishStatus;
	installs?: number | null;
	updatedAt?: number | null;
	/** Whether current user already has an instance in the personal library. */
	installedInUserLibrary: boolean;
	/** Locked version currently in user library (if installed). */
	installedVersion?: string;
	updateAvailable: boolean;
	canInstallToUser: boolean;
	canInstallToOrganization: boolean;
	canRequestOrganization: boolean;
}

/**
 * Installed or uploaded instance in a skill library (bindable).
 */
export interface SkillHubLibraryItem {
	scope: SkillLibraryScope;
	workspaceId: string;
	dirName: string;
	name: string;
	description?: string | null;
	origin: SkillOriginKind;
	installedFrom?: SkillInstalledFrom;
	version?: string;
	publisher?: string;
	visibility: SkillVisibility;
	boundAgentNames: string[];
	resourceCount: number;
	hasScripts: boolean;
	hasReferences: boolean;
	canBind: boolean;
	canEdit: boolean;
	canDelete: boolean;
}

export function defaultPublishStatus(visibility: SkillVisibility): SkillPublishStatus {
	return visibility === 'private' ? 'draft' : 'published';
}

export function marketplaceScopeLabel(scope: MarketplaceScope): string {
	switch (scope) {
		case 'organization':
			return '组织市场';
		case 'mine':
			return '我的市场';
		default:
			return '公共市场';
	}
}

export function libraryOriginLabel(origin: SkillOriginKind): string {
	return origin === 'upload' ? '个人上传' : '市场安装';
}

export function installTargetLabel(target: SkillInstallTarget): string {
	switch (target) {
		case 'organization_library':
			return '安装到组织技能库';
		case 'request_org':
			return '申请加入组织库';
		default:
			return '安装到我的技能';
	}
}
