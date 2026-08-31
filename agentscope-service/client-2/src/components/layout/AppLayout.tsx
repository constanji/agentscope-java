import { Outlet } from 'react-router-dom';

import { AppSidebar } from '@/components/layout/AppSidebar';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar';

export function AppLayout() {
	return (
		<div className="flex h-screen">
			<SidebarProvider defaultOpen>
				<AppSidebar />
				<SidebarInset className="relative flex-1 overflow-hidden bg-canvas">
					<SidebarTrigger className="absolute left-3 top-3 z-40 border bg-background shadow-sm md:hidden" aria-label="打开导航" />
					<Outlet />
				</SidebarInset>
			</SidebarProvider>
		</div>
	);
}
