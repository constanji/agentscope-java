import { useEffect, useState } from 'react';

import { loadSettings, saveSettings, type ClientSettings } from '@/config/client';

export function useClientSettings() {
	const [settings, setSettings] = useState(loadSettings);

	useEffect(() => {
		const sync = () => setSettings(loadSettings());
		window.addEventListener('client-settings-change', sync);
		return () => window.removeEventListener('client-settings-change', sync);
	}, []);

	const update = (patch: Partial<ClientSettings>) => {
		const next = { ...loadSettings(), ...patch };
		saveSettings(next);
		setSettings(next);
	};

	return { settings, update };
}
