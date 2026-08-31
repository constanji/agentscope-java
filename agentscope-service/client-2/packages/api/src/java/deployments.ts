import { javaRequest } from './auth';

export type TriggerType = 'cron' | 'webhook' | 'manual';

export interface Deployment {
	id: string;
	ownerId?: string;
	name: string;
	agentId: string;
	agentVersion?: number | null;
	environmentId: string;
	triggerType: TriggerType;
	cronExpression?: string | null;
	webhookToken?: string | null;
	enabled: boolean;
	lastRunAt?: number | null;
	lastSessionId?: string | null;
	lastStatus?: string | null;
	createdAt: number;
	updatedAt: number;
	archivedAt?: number | null;
}

export interface CreateDeploymentRequest {
	name: string;
	agentId: string;
	agentVersion?: number;
	environmentId?: string;
	triggerType: TriggerType;
	cronExpression?: string;
}

export const javaDeploymentApi = {
	list: () => javaRequest<Deployment[]>('/api/deployments'),
	get: (id: string) =>
		javaRequest<Deployment>(`/api/deployments/${encodeURIComponent(id)}`),
	create: (body: CreateDeploymentRequest) =>
		javaRequest<Deployment>('/api/deployments', { method: 'POST', body }),
	run: (id: string, message?: string) =>
		javaRequest<Deployment>(`/api/deployments/${encodeURIComponent(id)}/run`, {
			method: 'POST',
			body: message ? { text: message } : {},
		}),
	pause: (id: string) =>
		javaRequest<Deployment>(`/api/deployments/${encodeURIComponent(id)}/pause`, {
			method: 'POST',
		}),
	unpause: (id: string) =>
		javaRequest<Deployment>(
			`/api/deployments/${encodeURIComponent(id)}/unpause`,
			{ method: 'POST' },
		),
	archive: (id: string) =>
		javaRequest<Deployment>(
			`/api/deployments/${encodeURIComponent(id)}/archive`,
			{ method: 'POST' },
		),
	delete: (id: string) =>
		javaRequest<void>(`/api/deployments/${encodeURIComponent(id)}`, {
			method: 'DELETE',
		}),
};
