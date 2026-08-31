import type { ReactNode } from 'react';

/** BeCause ErrorMessage visual — no Because package dependency. */
export function LoginErrorMessage({ children }: { children: ReactNode }) {
	return (
		<div
			role="alert"
			aria-live="assertive"
			className="relative mb-4 rounded-xl border border-red-500/20 bg-red-950/40 px-4 py-3 text-sm text-red-100"
		>
			{children}
		</div>
	);
}
