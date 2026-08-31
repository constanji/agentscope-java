import { type ReactNode } from 'react';

/**
 * No-op upload provider — Python knowledge-base uploads are not used
 * on the Java Service path. Kept so App.tsx wiring stays stable.
 */
export function UploadProvider({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
