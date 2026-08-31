import { useCallback, useState } from 'react';

export type MarketplaceMode = 'discover' | 'mine';

const STORAGE_KEY = 'agentscope.marketplaceMode';

let current: MarketplaceMode | null = null;

function readStored(): MarketplaceMode | null {
	try {
		const value = sessionStorage.getItem(STORAGE_KEY);
		if (value === 'mine' || value === 'discover') return value;
	} catch {
		// sessionStorage can throw in private mode
	}
	return null;
}

function writeStored(value: MarketplaceMode) {
	try {
		sessionStorage.setItem(STORAGE_KEY, value);
	} catch {
		// ignore quota / private-mode failures
	}
}

/**
 * Shared discover/mine toggle for 专家 / 技能 / MCP.
 * Survives in-app navigation so "我的专家" → 技能 lands on 我的技能.
 */
export function useMarketplaceMode(fallback: MarketplaceMode) {
	const [mode, setModeState] = useState<MarketplaceMode>(() => {
		if (current) return current;
		current = readStored() ?? fallback;
		writeStored(current);
		return current;
	});

	const setMode = useCallback((next: MarketplaceMode) => {
		current = next;
		writeStored(next);
		setModeState(next);
	}, []);

	return { mode, setMode };
}
