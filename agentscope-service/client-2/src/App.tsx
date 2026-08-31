import { Onborda, OnbordaProvider } from 'onborda';
import { Suspense, lazy, useMemo, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { Toaster } from 'sonner';

import { RouteError } from '@/components/error/RouteError';
import { AppLayout } from '@/components/layout/AppLayout';
import { PrivateRoute } from '@/components/layout/PrivateRoute';
import { buildChatTour } from '@/components/tour/chatTourSteps';
import { TourCard } from '@/components/tour/TourCard';
import { UploadProvider } from '@/context/UploadContext';
import { useTranslation } from '@/i18n/useI18n';
import { ChatPage } from '@/pages/chat';
import { AgentsPage } from '@/pages/agents';
import { LoginPage } from '@/pages/LoginPage';
import { UnsupportedPage } from '@/pages/UnsupportedPage';

const SettingsPage = lazy(() =>
	import('@/pages/settings').then((m) => ({ default: m.SettingsPage })),
);
const HistoryPage = lazy(() =>
	import('@/pages/history').then((m) => ({ default: m.HistoryPage })),
);
const SessionHistoryPage = lazy(() =>
	import('@/pages/history/SessionHistoryPage').then((m) => ({
		default: m.SessionHistoryPage,
	})),
);
const HistoryComponentsPage = lazy(() =>
	import('@/pages/history/components').then((m) => ({
		default: m.HistoryComponentsPage,
	})),
);
const SkillPage = lazy(() =>
	import('@/pages/skill/JavaSkillPage').then((m) => ({ default: m.SkillPage })),
);
const ChannelPage = lazy(() =>
	import('@/pages/channel/JavaChannelPage').then((m) => ({
		default: m.ChannelPage,
	})),
);
const SchedulePage = lazy(() =>
	import('@/pages/schedule/JavaSchedulePage').then((m) => ({
		default: m.SchedulePage,
	})),
);
const CredentialPage = lazy(() =>
	import('@/pages/credential/JavaCredentialPage').then((m) => ({
		default: m.CredentialPage,
	})),
);
const EnvironmentPage = lazy(() =>
	import('@/pages/environment/JavaEnvironmentPage').then((m) => ({
		default: m.EnvironmentPage,
	})),
);
const McpPage = lazy(() =>
	import('@/pages/mcp/JavaMcpPage').then((m) => ({ default: m.McpPage })),
);

function RouteFallback() {
	return (
		<div className="flex h-full items-center justify-center p-8 text-sm text-muted-foreground">
			加载中…
		</div>
	);
}

function LazyPage({ children }: { children: ReactNode }) {
	return <Suspense fallback={<RouteFallback />}>{children}</Suspense>;
}

const router = createBrowserRouter([
	{ path: '/login', element: <LoginPage />, errorElement: <RouteError /> },
	{
		element: (
			<PrivateRoute>
				<AppLayout />
			</PrivateRoute>
		),
		errorElement: <RouteError />,
		children: [
			{
				errorElement: <RouteError />,
				children: [
					{ path: '/', element: <Navigate to="/agents" replace /> },
					{ path: '/agents', element: <AgentsPage /> },
					{
						path: '/chat/:agentId?/:sessionId?/:memberId?',
						element: <ChatPage />,
					},
					{
						path: '/schedule',
						element: (
							<LazyPage>
								<SchedulePage />
							</LazyPage>
						),
					},
					{
						path: '/channel',
						element: (
							<LazyPage>
								<ChannelPage />
							</LazyPage>
						),
					},
					{
						path: '/credential',
						element: (
							<LazyPage>
								<CredentialPage />
							</LazyPage>
						),
					},
					{
						path: '/environment',
						element: (
							<LazyPage>
								<EnvironmentPage />
							</LazyPage>
						),
					},
					{
						path: '/mcp',
						element: (
							<LazyPage>
								<McpPage />
							</LazyPage>
						),
					},
					{ path: '/mcp/:hubId', element: <Navigate to="/mcp" replace /> },
					{
						path: '/skill',
						element: (
							<LazyPage>
								<SkillPage />
							</LazyPage>
						),
					},
					{ path: '/skill/:hubId', element: <Navigate to="/skill" replace /> },
					{
						path: '/knowledge',
						element: (
							<UnsupportedPage
								title="知识库"
								detail="官方 Service 暂无等价知识库产品接口（仅有 memory-stores）。不会伪造 Python KB。"
							/>
						),
					},
					{
						path: '/knowledge/:kbId',
						element: <Navigate to="/knowledge" replace />,
					},
					{
						path: '/settings',
						element: (
							<LazyPage>
								<SettingsPage />
							</LazyPage>
						),
					},
					{
						path: '/history',
						element: (
							<LazyPage>
								<SessionHistoryPage />
							</LazyPage>
						),
					},
					{
						path: '/history/mock',
						element: (
							<LazyPage>
								<HistoryPage />
							</LazyPage>
						),
					},
					{
						path: '/history/components',
						element: (
							<LazyPage>
								<HistoryComponentsPage />
							</LazyPage>
						),
					},
					{ path: '/setup', element: <Navigate to="/settings" replace /> },
				],
			},
		],
	},
]);

function App() {
	const { t } = useTranslation();
	const tours = useMemo(() => [buildChatTour(t)], [t]);

	return (
		<OnbordaProvider>
			<Onborda
				steps={tours}
				cardComponent={TourCard}
				shadowOpacity="0.6"
				cardTransition={{ type: 'spring', duration: 0.4 }}
			>
				<UploadProvider>
					<RouterProvider router={router} />
				</UploadProvider>
				<Toaster richColors position="top-right" />
			</Onborda>
		</OnbordaProvider>
	);
}

export default App;
