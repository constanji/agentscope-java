import { App as AntApp, ConfigProvider, theme as antTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { useEffect, useState, type ReactNode } from 'react';

function readDark() {
	return document.documentElement.classList.contains('dark');
}

/**
 * Keeps Ant Design tokens in sync with the client theme class on `<html>`.
 * `applyTheme` dispatches `client-theme-change`; a MutationObserver covers
 * any other class toggles.
 */
export function AntConfigRoot({ children }: { children: ReactNode }) {
	const [isDark, setIsDark] = useState(readDark);

	useEffect(() => {
		const sync = () => setIsDark(readDark());
		window.addEventListener('client-theme-change', sync);
		const observer = new MutationObserver(sync);
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class', 'data-theme'],
		});
		return () => {
			window.removeEventListener('client-theme-change', sync);
			observer.disconnect();
		};
	}, []);

	return (
		<ConfigProvider
			locale={zhCN}
			theme={{
				cssVar: { key: 'goodeepagent' },
				algorithm: isDark ? antTheme.darkAlgorithm : antTheme.defaultAlgorithm,
				token: {
					colorPrimary: '#4f63ff',
					colorSuccess: '#52c41a',
					colorWarning: '#faad14',
					colorError: '#ff4d4f',
					borderRadius: 8,
					fontFamily: 'Geist Variable, sans-serif',
				},
				components: {
					Card: { borderRadiusLG: 8 },
					Modal: { borderRadiusLG: 8 },
					Drawer: { borderRadiusLG: 8 },
					Button: { borderRadius: 8 },
				},
			}}
		>
			<AntApp>{children}</AntApp>
		</ConfigProvider>
	);
}
