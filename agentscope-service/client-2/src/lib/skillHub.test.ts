import { describe, expect, it } from 'vitest';

import type { Marketplace, MarketplaceSkill, WorkspaceSkillInfo } from '@web/api';

import {
	filterCatalogByScope,
	filterLibraryByOrigin,
	resolveMarketplaceScope,
	toCatalogItem,
	toLibraryItem,
	withBuiltinClawHub,
} from './skillHub';

const baseMarket = (over: Partial<Marketplace> = {}): Marketplace => ({
	id: 'm1',
	name: 'ClawHub',
	type: 'git',
	enabled: true,
	...over,
});

describe('skillHub scope model', () => {
	it('injects ClawHub when the list API returns nothing', () => {
		const injected = withBuiltinClawHub([]);
		expect(injected).toHaveLength(1);
		expect(injected[0]?.id).toBe('clawhub');
		expect(withBuiltinClawHub(injected)).toEqual(injected);
	});

	it('treats built-in ClawHub as a public discover source', () => {
		expect(
			resolveMarketplaceScope(baseMarket({ id: 'clawhub', type: 'clawhub' })),
		).toBe('public');
	});

	it('classifies marketplaces by explicit scope/visibility then heuristics', () => {
		expect(resolveMarketplaceScope(baseMarket({ scope: 'organization' }))).toBe(
			'organization',
		);
		expect(resolveMarketplaceScope(baseMarket({ visibility: 'public' }))).toBe('public');
		expect(resolveMarketplaceScope(baseMarket({ name: 'Acme 组织 Skills' }))).toBe(
			'organization',
		);
		expect(resolveMarketplaceScope(baseMarket())).toBe('public');
	});

	it('marks catalog install as user-library instance, not ownership of market row', () => {
		const installed: WorkspaceSkillInfo[] = [
			{
				dirName: 'foo',
				name: 'foo',
				sizeBytes: 1,
				resourceCount: 0,
				hasReferences: false,
				hasScripts: false,
				origin: 'marketplace',
				marketplace: {
					repoType: 'git',
					repoLocation: 'x',
					originalName: 'foo',
					installedAt: '2026-01-01',
					version: '1.0.0',
				},
			},
		];
		const skill: MarketplaceSkill = {
			name: 'foo',
			version: '1.1.0',
			author: 'alice',
		};
		const item = toCatalogItem(baseMarket(), skill, installed);
		expect(item.installedInUserLibrary).toBe(true);
		expect(item.updateAvailable).toBe(true);
		expect(item.canInstallToUser).toBe(true);
		expect(item.canInstallToOrganization).toBe(false);
		expect(item.marketplaceScope).toBe('public');
	});

	it('matches catalog install by dirName when display name differs', () => {
		const installed: WorkspaceSkillInfo[] = [
			{
				dirName: 'contract-ai-review',
				name: '合同审查',
				sizeBytes: 1,
				resourceCount: 0,
				hasReferences: false,
				hasScripts: false,
				origin: 'marketplace',
				installedFrom: { skillName: 'contract-ai-review', marketplaceId: 'clawhub' },
			},
		];
		const item = toCatalogItem(
			baseMarket({ id: 'clawhub', type: 'clawhub' }),
			{ name: 'contract-ai-review', description: '审查合同' },
			installed,
		);
		expect(item.installedInUserLibrary).toBe(true);
	});

	it('separates upload vs marketplace_install library items', () => {
		const upload = toLibraryItem('ws', {
			dirName: 'a',
			name: 'a',
			sizeBytes: 1,
			resourceCount: 0,
			hasReferences: false,
			hasScripts: false,
			origin: 'custom',
		});
		const installed = toLibraryItem('ws', {
			dirName: 'b',
			name: 'b',
			sizeBytes: 1,
			resourceCount: 0,
			hasReferences: false,
			hasScripts: false,
			origin: 'marketplace',
			installedFrom: { skillName: 'b', marketplaceId: 'm1', version: '2' },
		});
		expect(upload.origin).toBe('upload');
		expect(installed.origin).toBe('marketplace_install');
		expect(filterLibraryByOrigin([upload, installed], 'upload')).toEqual([upload]);
		expect(filterLibraryByOrigin([upload, installed], 'marketplace_install')).toEqual([
			installed,
		]);
	});

	it('treats marketplace sidecar as installed even if origin is still custom', () => {
		const item = toLibraryItem('ws', {
			dirName: 'contract-ai-review',
			name: '合同审查',
			sizeBytes: 1,
			resourceCount: 0,
			hasReferences: false,
			hasScripts: false,
			origin: 'custom',
			marketplace: {
				repoType: 'clawhub',
				repoLocation: '',
				originalName: 'contract-ai-review',
				installedAt: '',
				marketplaceId: 'clawhub',
			},
		});
		expect(item.origin).toBe('marketplace_install');
		expect(item.installedFrom?.skillName).toBe('contract-ai-review');
	});

	it('filters catalog by marketplace scope', () => {
		const publicItem = toCatalogItem(baseMarket({ scope: 'public' }), { name: 'p' }, []);
		const orgItem = toCatalogItem(
			baseMarket({ id: 'm2', name: 'Org Hub', scope: 'organization' }),
			{ name: 'o' },
			[],
		);
		expect(filterCatalogByScope([publicItem, orgItem], 'organization')).toEqual([orgItem]);
		expect(filterCatalogByScope([publicItem, orgItem], 'public')).toEqual([publicItem]);
	});
});
