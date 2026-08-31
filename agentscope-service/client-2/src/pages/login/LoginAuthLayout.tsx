import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

/** BeCause-style auth shell: black canvas, centered column, top logo slot. */
export function LoginAuthLayout({
	children,
	header,
	footer,
	className,
}: {
	children: ReactNode;
	header?: ReactNode;
	footer?: ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				'relative flex min-h-dvh flex-col bg-black text-white',
				className,
			)}
		>
			<div className="flex flex-1 flex-col items-center justify-center px-6 py-10">
				<img
					src="/brand/brand-lockup.png"
					alt="领元 GoodeepAgent"
					className="mb-8 h-12 w-auto max-w-[280px] object-contain sm:h-14"
				/>
				{header ? (
					<h1
						className="mb-8 text-center text-3xl font-semibold tracking-tight text-white"
						style={{ userSelect: 'none' }}
					>
						{header}
					</h1>
				) : null}
				<div className="w-full max-w-[17.5rem] sm:max-w-[18.5rem]">{children}</div>
			</div>
			{footer}
		</div>
	);
}
