import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import './index.css';
import './i18n';
import App from './App.tsx';
import { AntConfigRoot } from '@/components/chat/AntConfigRoot.tsx';
import { TooltipProvider } from '@/components/ui/tooltip.tsx';
import { configureClientApi, isMockMode } from '@/config/client';

async function bootstrap() {
	configureClientApi();
	if (isMockMode()) {
		const { mockWorker } = await import('@/mocks/browser');
		await mockWorker.start({ onUnhandledRequest: 'bypass', quiet: true });
	}

	createRoot(document.getElementById('root')!).render(
		<StrictMode>
			<AntConfigRoot>
				<TooltipProvider>
					<App />
				</TooltipProvider>
			</AntConfigRoot>
		</StrictMode>,
	);
}

void bootstrap();
