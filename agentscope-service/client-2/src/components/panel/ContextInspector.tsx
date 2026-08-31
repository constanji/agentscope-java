import { Drawer } from 'antd';

import type { PanelDescriptor } from './PanelDock';

/**
 * Single-panel context inspector. Replaces the permanent multi-column
 * `PanelDock`: only one panel is visible at a time, as a Drawer.
 */
export function ContextInspector({
	open,
	panel,
	onClose,
	isMobile = false,
}: {
	open: boolean;
	panel: PanelDescriptor | null;
	onClose: () => void;
	isMobile?: boolean;
}) {
	return (
		<Drawer
			open={open}
			onClose={onClose}
			placement={isMobile ? 'bottom' : 'right'}
			width={isMobile ? '100%' : 380}
			height={isMobile ? '88dvh' : undefined}
			title={
				panel ? (
					<span className="flex items-center gap-2">
						{panel.icon}
						{panel.title}
					</span>
				) : null
			}
			extra={panel?.actions}
			destroyOnHidden
			styles={{ body: { padding: 12 } }}
		>
			{panel?.content}
		</Drawer>
	);
}
