import { Navigate } from 'react-router-dom';
import { getToken } from '@web/api';
import { isMockMode } from '@/config/client';

/** Require JWT (or Mock mode) before entering the app shell. */
export function PrivateRoute({ children }: { children: React.ReactElement }) {
	if (isMockMode() || getToken()) {
		return children;
	}
	return <Navigate to="/login" replace />;
}
