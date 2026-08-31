import { http, HttpResponse, delay } from 'msw';
import type { SessionEvent } from '@web/api';

type MockSession = {
  id: string;
  agentId: string;
  environmentId: string;
  status: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
  events: SessionEvent[];
  seq: number;
  agentOverridesJson?: string | null;
  memoryStoreIds?: string[];
  vaultIds?: string[];
};

const now = () => Date.now();

type MockSkillRef = {
  type?: string;
  name?: string;
  id?: string;
  version?: string;
  workspaceId?: string;
};


type MockMcpServer = {
  name: string;
  type?: string;
  transport?: string;
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  enableTools?: string[];
};

type MockToolset = {
  type: string;
  mcpServerName?: string;
  defaultConfig?: Record<string, unknown>;
  configs?: Array<Record<string, unknown>>;
};

type MockAgent = {
  id: string;
  name: string;
  description: string;
  category: string;
  system: string;
  model: string;
  maxIters?: number;
  tools: MockToolset[];
  mcpServers: MockMcpServer[];
  skills: MockSkillRef[];
  modelBinding?: Record<string, unknown> | null;
  scope: 'user';
  ownerId?: string;
  createdAt: number;
  updatedAt: number;
  defaultEnvironmentId: string;
  defaultVaultIds?: string[];
  version: number;
  archivedAt: number | null;
  tierForCurrentUser?: string;
};

const mockAgent: MockAgent = {
  id: 'agt_demo',
  name: 'Demo Agent',
  description: 'Mock agent for workbench Phase A',
  category: '通用',
  system: 'You are a helpful assistant.',
  model: 'mock-model',
  maxIters: 20,
  tools: [
    {
      type: 'agent_toolset',
      defaultConfig: { enabled: true, permissionPolicy: { type: 'always_ask' } },
      configs: [{ name: 'write_file', enabled: true, permissionPolicy: { type: 'always_ask' } }],
    },
    {
      type: 'mcp_toolset',
      mcpServerName: 'mock-mcp',
      defaultConfig: { enabled: true, permissionPolicy: { type: 'always_allow' } },
    },
  ],
  mcpServers: [
    {
      name: 'mock-mcp',
      type: 'url',
      transport: 'sse',
      url: 'http://127.0.0.1:3100/sse',
    },
  ],
  skills: [],
  modelBinding: null,
  scope: 'user',
  createdAt: now(),
  updatedAt: now(),
  defaultEnvironmentId: 'env_local',
  defaultVaultIds: [],
  version: 1,
  archivedAt: null,
  ownerId: 'u_admin',
  tierForCurrentUser: 'EDIT',
};

/** Mutable agent store so the in-app editor can exercise create/archive/delete. */
const agents = new Map<string, MockAgent>([[mockAgent.id, mockAgent]]);

const sharedAgents = new Map<string, MockAgent>([
  [
    'agt_shared',
    {
      id: 'agt_shared',
      name: 'Shared Demo',
      description: 'Shared with current user (RUN)',
      category: '通用',
      system: 'You are a shared assistant.',
      model: 'mock-model',
      maxIters: 20,
      tools: [],
      mcpServers: [],
      skills: [],
      modelBinding: null,
      scope: 'user',
      ownerId: 'u_peer',
      createdAt: now(),
      updatedAt: now(),
      defaultEnvironmentId: 'env_local',
      defaultVaultIds: [],
      version: 2,
      archivedAt: null,
      tierForCurrentUser: 'RUN',
    },
  ],
]);

const agentVersions = new Map<string, Array<{ version: number; createdAt: number; snapshot: Record<string, unknown> }>>([
  [mockAgent.id, [{ version: 1, createdAt: mockAgent.createdAt, snapshot: { name: mockAgent.name } }]],
  ['agt_shared', [{ version: 2, createdAt: now(), snapshot: { name: 'Shared Demo' } }]],
]);

const agentShares = new Map<
  string,
  Array<{ granteeType: string; granteeId: string; tier: string; createdAt: number }>
>([[mockAgent.id, []]]);

function findAgent(id: unknown): MockAgent | undefined {
  return agents.get(String(id));
}

type MockEnvironment = {
  id: string;
  name: string;
  type: string;
  config: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  archivedAt: number | null;
};

const mockEnv: MockEnvironment = {
  id: 'env_local',
  name: 'default-local',
  type: 'local',
  config: {},
  createdAt: now(),
  updatedAt: now(),
  archivedAt: null,
};

const environments = new Map<string, MockEnvironment>([[mockEnv.id, mockEnv]]);

type MockMarketplace = {
  id: string;
  name: string;
  type: string;
  config: Record<string, unknown>;
  enabled: boolean;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
};

type MockWorkspaceSkill = {
  dirName: string;
  name: string;
  description: string | null;
  sizeBytes: number;
  resourceCount: number;
  hasReferences: boolean;
  hasScripts: boolean;
  origin: 'custom' | 'marketplace';
  marketplace?: {
    repoType: string;
    repoLocation: string;
    originalName: string;
    installedAt: string;
  };
};

type MockCredential = {
  id: string;
  type: string;
  label: string;
  baseUrl: string | null;
  hasSecret: boolean;
  maskedSecret: string | null;
  models: string[];
  createdAt: number;
  updatedAt: number;
};

const DEFAULT_MARKETPLACES: MockMarketplace[] = [
  {
    id: 'clawhub',
    name: 'ClawHub',
    type: 'clawhub',
    config: { baseUrl: 'https://clawhub.ai' },
    enabled: true,
    ownerId: 'system',
    createdAt: now(),
    updatedAt: now(),
  },
];

const DEFAULT_MARKET_SKILLS = [
  {
    name: 'pdf-report',
    dirName: 'pdf-report',
    description: '生成 PDF 报告，支持表格与图表导出。',
    type: 'git',
    tags: ['办公效率', '报表'],
    author: 'clawhub',
    installs: 120,
    downloads: 120,
    updatedAt: now() - 86400000,
  },
  {
    name: 'web-research',
    dirName: 'web-research',
    description: '联网检索并汇总结构化结果。',
    type: 'git',
    tags: ['调研', 'workflow'],
    author: 'clawhub',
    installs: 86,
    downloads: 86,
    updatedAt: now() - 3600000,
  },
  {
    name: 'sql-explain',
    dirName: 'sql-explain',
    description: '解释与优化 SQL，适合数据分析场景。',
    type: 'git',
    tags: ['数据分析', 'sql'],
    author: 'clawhub',
    installs: 45,
    downloads: 45,
    updatedAt: now() - 7200000,
  },
];

const DEFAULT_AGENT_SKILLS: MockWorkspaceSkill[] = [
  {
    dirName: 'demo-skill',
    name: 'demo-skill',
    description: 'Mock agent skill for $ suggestions',
    sizeBytes: 512,
    resourceCount: 1,
    hasReferences: false,
    hasScripts: false,
    origin: 'custom',
  },
];

const DEFAULT_CREDENTIALS: MockCredential[] = [
  {
    id: 'cred_dashscope',
    type: 'dashscope',
    label: 'Mock DashScope',
    baseUrl: null,
    hasSecret: true,
    maskedSecret: 'sk-****abcd',
    models: [],
    createdAt: now(),
    updatedAt: now(),
  },
];

const sessions = new Map<string, MockSession>();
const streamWaiters = new Map<string, Set<(event: SessionEvent) => void>>();
let marketplaces: MockMarketplace[] = [...DEFAULT_MARKETPLACES];
let agentSkills: MockWorkspaceSkill[] = [...DEFAULT_AGENT_SKILLS];
/** Markdown bodies for skills written through `PUT .../skills/workspace/:name`. */
let skillMarkdown = new Map<string, string>();
let credentials: MockCredential[] = [...DEFAULT_CREDENTIALS];
/** When true, next stream connection fails once to exercise reconnect. */
let forceDisconnectOnce = false;

type MockWorkspaceRow = {
  id: string;
  name: string;
  description: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  skillCount: number;
  mcpServers?: MockMcpServer[];
  tools?: MockToolset[];
};

const mockWorkspaces = new Map<string, MockWorkspaceRow>([
  [
    'ws_demo',
    {
      id: 'ws_demo',
      name: 'Demo Workspace',
      description: 'Mock workspace',
      version: 1,
      createdAt: now(),
      updatedAt: now(),
      skillCount: 1,
      mcpServers: [],
      tools: [],
    },
  ],
]);

const librarySkills = new Map<string, MockWorkspaceSkill[]>([
  [
    'ws_demo',
    [
      {
        dirName: 'demo-skill',
        name: 'demo-skill',
        description: 'Mock workspace skill',
        sizeBytes: 1024,
        resourceCount: 1,
        hasReferences: false,
        hasScripts: false,
        origin: 'custom',
      },
    ],
  ],
]);
const librarySkillMarkdown = new Map<string, string>();

export function resetJavaMockData(): void {
	sessions.clear();
	streamWaiters.clear();
	forceDisconnectOnce = false;
	marketplaces = [...DEFAULT_MARKETPLACES];
	agentSkills = [...DEFAULT_AGENT_SKILLS];
	skillMarkdown = new Map();
	credentials = [...DEFAULT_CREDENTIALS];
	mockWorkspaces.clear();
	mockWorkspaces.set('ws_demo', {
		id: 'ws_demo',
		name: 'Demo Workspace',
		description: 'Mock workspace',
		version: 1,
		createdAt: now(),
		updatedAt: now(),
		skillCount: 1,
		mcpServers: [],
		tools: [],
	});
	librarySkills.clear();
	librarySkills.set('ws_demo', [
		{
			dirName: 'demo-skill',
			name: 'demo-skill',
			description: 'Mock workspace skill',
			sizeBytes: 1024,
			resourceCount: 1,
			hasReferences: false,
			hasScripts: false,
			origin: 'custom',
		},
	]);
	librarySkillMarkdown.clear();
	mockAgent.skills = [];
	mockAgent.category = '通用';
	mockAgent.mcpServers = [
		{ name: 'mock-mcp', type: 'url', transport: 'sse', url: 'http://127.0.0.1:3100/sse' },
	];
	mockAgent.version = 1;
	mockAgent.archivedAt = null;
	mockAgent.defaultVaultIds = [];
	mockAgent.tierForCurrentUser = 'EDIT';
	agents.clear();
	agents.set(mockAgent.id, mockAgent);
	sharedAgents.clear();
	sharedAgents.set('agt_shared', {
		id: 'agt_shared',
		name: 'Shared Demo',
		description: 'Shared with current user (RUN)',
		category: '通用',
		system: 'You are a shared assistant.',
		model: 'mock-model',
		maxIters: 20,
		tools: [],
		mcpServers: [],
		skills: [],
		modelBinding: null,
		scope: 'user',
		ownerId: 'u_peer',
		createdAt: now(),
		updatedAt: now(),
		defaultEnvironmentId: 'env_local',
		defaultVaultIds: [],
		version: 2,
		archivedAt: null,
		tierForCurrentUser: 'RUN',
	});
	agentVersions.clear();
	agentVersions.set(mockAgent.id, [
		{ version: 1, createdAt: mockAgent.createdAt, snapshot: { name: mockAgent.name } },
	]);
	agentVersions.set('agt_shared', [
		{ version: 2, createdAt: now(), snapshot: { name: 'Shared Demo' } },
	]);
	agentShares.clear();
	agentShares.set(mockAgent.id, []);
	environments.clear();
	environments.set(mockEnv.id, {
		...mockEnv,
		archivedAt: null,
		updatedAt: now(),
	});
}

/** Test helper: next SSE open returns 503 once. */
export function armMockStreamDisconnect(): void {
	forceDisconnectOnce = true;
}

function pushEvent(session: MockSession, type: string, payload: Record<string, unknown> = {}): SessionEvent {
  session.seq += 1;
  const event: SessionEvent = {
    id: `evt_${session.id}_${session.seq}`,
    sessionId: session.id,
    seq: session.seq,
    type,
    payload,
    createdAt: now(),
  };
  session.events.push(event);
  session.updatedAt = now();
  session.status =
    type === 'session.status_running'
      ? 'running'
      : type === 'session.status_idle'
        ? 'idle'
        : type === 'session.status_requires_action' || type === 'session.requires_action'
          ? 'requires_action'
          : session.status;
  const waiters = streamWaiters.get(session.id);
  if (waiters) {
    for (const cb of waiters) cb(event);
  }
  return event;
}

function encodeSse(event: SessionEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

async function runMockTurn(session: MockSession, text: string, options?: { regenerate?: boolean }) {
  pushEvent(session, 'session.status_running');
  await delay(120);

  const thinkId = `think_${session.seq + 1}`;
  const startThink: SessionEvent = {
    id: `es_${thinkId}`,
    sessionId: session.id,
    seq: session.seq,
    type: 'event_start',
    payload: { event_id: thinkId, type: 'agent.thinking' },
    createdAt: now(),
  };
  streamWaiters.get(session.id)?.forEach((cb) => cb(startThink));
  const deltaThink: SessionEvent = {
    id: `ed_${thinkId}`,
    sessionId: session.id,
    seq: session.seq,
    type: 'event_delta',
    payload: { event_id: thinkId, type: 'agent.thinking', delta: '考虑如何回复…' },
    createdAt: now(),
  };
  streamWaiters.get(session.id)?.forEach((cb) => cb(deltaThink));
  pushEvent(session, 'agent.thinking', { text: '考虑如何回复…' });

  if (/confirm|权限|删除|write/i.test(text)) {
    pushEvent(session, 'agent.tool_use', {
      id: 'call_mock_1',
      name: 'write_file',
      input: { path: 'demo.txt', content: text },
    });
    pushEvent(session, 'session.requires_action', {
      toolUseId: 'call_mock_1',
      toolName: 'write_file',
      input: { path: 'demo.txt', content: text },
    });
    pushEvent(session, 'session.status_requires_action');
    return;
  }

  if (/error|报错|失败/i.test(text)) {
    pushEvent(session, 'agent.message', { text: '即将失败…' });
    pushEvent(session, 'session.error', {
      error: { code: 'turn_failed', message: 'mock induced error' },
    });
    pushEvent(session, 'session.status_idle');
    return;
  }

  const msgId = `msg_${session.seq + 1}`;
  streamWaiters.get(session.id)?.forEach((cb) =>
    cb({
      id: `es_${msgId}`,
      sessionId: session.id,
      seq: session.seq,
      type: 'event_start',
      payload: { event_id: msgId, type: 'agent.message' },
      createdAt: now(),
    }),
  );
  const replyText = options?.regenerate
    ? '这是重新生成的 Mock 回复。'
    : '你好，这是 Mock 回复。';
  const chunks = options?.regenerate
    ? ['这是', '重新生成的 ', 'Mock 回复。']
    : ['你好，', '这是 Mock ', '回复。'];
  for (const chunk of chunks) {
    await delay(80);
    streamWaiters.get(session.id)?.forEach((cb) =>
      cb({
        id: `ed_${msgId}_${chunk}`,
        sessionId: session.id,
        seq: session.seq,
        type: 'event_delta',
        payload: { event_id: msgId, type: 'agent.message', delta: chunk },
        createdAt: now(),
      }),
    );
  }
  pushEvent(session, 'agent.message', { text: replyText });
  pushEvent(session, 'session.status_idle');
}

export const handlers = [
  http.post('/api/auth/login', async ({ request }) => {
    const body = (await request.json()) as { username?: string; password?: string };
    if (body.username === 'admin' && body.password === 'admin') {
      return HttpResponse.json({
        token: 'mock-jwt-token',
        userId: 'u_admin',
        username: 'admin',
        roles: ['admin'],
      });
    }
    return HttpResponse.json({ message: 'Invalid credentials' }, { status: 401 });
  }),

  http.get('/api/auth/me', () =>
    HttpResponse.json({
      userId: 'u_admin',
      username: 'admin',
      roles: ['admin'],
      isAdmin: true,
    }),
  ),

  http.get('/api/agents', ({ request }) => {
    const url = new URL(request.url);
    const visibility = (url.searchParams.get('visibility') || 'owned').toLowerCase();
    if (visibility === 'shared') {
      return HttpResponse.json(
        [...sharedAgents.values()].filter((a) => !a.archivedAt),
      );
    }
    if (visibility === 'all') {
      return HttpResponse.json([
        ...[...agents.values()].filter((a) => !a.archivedAt),
        ...[...sharedAgents.values()].filter((a) => !a.archivedAt),
      ]);
    }
    return HttpResponse.json([...agents.values()].filter((a) => !a.archivedAt));
  }),
  http.post('/api/agents', async ({ request }) => {
    const body = (await request.json()) as Partial<MockAgent> & { name?: string };
    if (!body.name) {
      return HttpResponse.json({ message: 'name required' }, { status: 400 });
    }
    const created: MockAgent = {
      id: `agt_${Math.random().toString(36).slice(2, 8)}`,
      name: body.name,
      description: body.description ?? '',
      category: body.category || '通用',
      system: body.system ?? '',
      model: body.model ?? '',
      maxIters: body.maxIters ?? 20,
      tools: body.tools ?? [],
      mcpServers: body.mcpServers ?? [],
      skills: body.skills ?? [],
      modelBinding: body.modelBinding ?? null,
      scope: 'user',
      createdAt: now(),
      updatedAt: now(),
      defaultEnvironmentId: body.defaultEnvironmentId || 'env_local',
      defaultVaultIds: body.defaultVaultIds ?? [],
      version: 1,
      archivedAt: null,
      tierForCurrentUser: 'EDIT',
    };
    agents.set(created.id, created);
    agentVersions.set(created.id, [
      { version: 1, createdAt: created.createdAt, snapshot: { name: created.name } },
    ]);
    agentShares.set(created.id, []);
    return HttpResponse.json(created);
  }),
  http.get('/api/agents/:id', ({ params }) => {
    const found =
      findAgent(params.id) ?? sharedAgents.get(String(params.id)) ?? null;
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.put('/api/agents/:id', async ({ params, request }) => {
    const found = findAgent(params.id);
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const body = (await request.json()) as Partial<MockAgent> & { version?: number };
    if (body.version !== found.version) {
      return HttpResponse.json(
        { error: { code: 'version_conflict', message: 'stale agent version' } },
        { status: 409 },
      );
    }
    if (body.skills) found.skills = body.skills;
    if (body.tools) found.tools = body.tools;
    if (body.mcpServers) found.mcpServers = body.mcpServers;
    if (body.modelBinding !== undefined) found.modelBinding = body.modelBinding;
    if (body.name) found.name = body.name;
    if (body.description !== undefined) found.description = body.description;
    if (body.category !== undefined) found.category = body.category || '通用';
    if (body.system !== undefined) found.system = body.system;
    if (body.model !== undefined) found.model = body.model;
    if (body.maxIters !== undefined) found.maxIters = body.maxIters;
    if (body.defaultEnvironmentId !== undefined) {
      found.defaultEnvironmentId = body.defaultEnvironmentId || 'env_local';
    }
    if (body.defaultVaultIds !== undefined) found.defaultVaultIds = body.defaultVaultIds;
    found.version += 1;
    found.updatedAt = now();
    const versions = agentVersions.get(found.id) ?? [];
    versions.push({
      version: found.version,
      createdAt: found.updatedAt,
      snapshot: { name: found.name },
    });
    agentVersions.set(found.id, versions);
    return HttpResponse.json(found);
  }),
  http.post('/api/agents/:id/archive', ({ params }) => {
    const found = findAgent(params.id);
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    found.archivedAt = now();
    found.updatedAt = now();
    return HttpResponse.json(found);
  }),
  http.delete('/api/agents/:id', ({ params }) => {
    if (!agents.delete(String(params.id))) {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/agents/:id/clone', ({ params }) => {
    const src =
      findAgent(params.id) ?? sharedAgents.get(String(params.id)) ?? null;
    if (!src) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const created: MockAgent = {
      ...structuredClone(src),
      id: `agt_${Math.random().toString(36).slice(2, 8)}`,
      name: `${src.name} (copy)`,
      createdAt: now(),
      updatedAt: now(),
      version: 1,
      archivedAt: null,
      tierForCurrentUser: 'EDIT',
      ownerId: 'u_admin',
    };
    agents.set(created.id, created);
    agentVersions.set(created.id, [
      { version: 1, createdAt: created.createdAt, snapshot: { name: created.name } },
    ]);
    agentShares.set(created.id, []);
    return HttpResponse.json(created);
  }),
  http.get('/api/agents/:id/versions', ({ params }) => {
    const id = String(params.id);
    if (!findAgent(id) && !sharedAgents.has(id)) {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    return HttpResponse.json(agentVersions.get(id) ?? []);
  }),
  http.get('/api/agents/:id/shares', ({ params }) => {
    const id = String(params.id);
    if (!findAgent(id)) {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    return HttpResponse.json(agentShares.get(id) ?? []);
  }),
  http.post('/api/agents/:id/shares', async ({ params, request }) => {
    const id = String(params.id);
    if (!findAgent(id)) {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    const body = (await request.json()) as {
      granteeType: string;
      granteeId: string | null;
      tier: string;
    };
    const list = agentShares.get(id) ?? [];
    const grant = {
      granteeType: body.granteeType,
      granteeId: body.granteeId ?? '',
      tier: body.tier,
      createdAt: now(),
    };
    const next = [
      ...list.filter(
        (s) =>
          !(s.granteeType === grant.granteeType && s.granteeId === grant.granteeId),
      ),
      grant,
    ];
    agentShares.set(id, next);
    return HttpResponse.json(next);
  }),
  http.delete('/api/agents/:id/shares/:granteeType/:granteeId', ({ params }) => {
    const id = String(params.id);
    const list = agentShares.get(id) ?? [];
    agentShares.set(
      id,
      list.filter(
        (s) =>
          !(
            s.granteeType === String(params.granteeType) &&
            s.granteeId === String(params.granteeId)
          ),
      ),
    );
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/environments', () =>
    HttpResponse.json([...environments.values()].filter((e) => !e.archivedAt)),
  ),
  http.get('/api/environments/default', () => {
    const active = [...environments.values()].filter((e) => !e.archivedAt);
    const preferred = active.find((e) => e.type === 'local') ?? active[0] ?? mockEnv;
    if (!environments.has(preferred.id)) environments.set(preferred.id, preferred);
    return HttpResponse.json(preferred);
  }),
  http.get('/api/environments/:id', ({ params }) => {
    const found = environments.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.post('/api/environments', async ({ request }) => {
    const body = (await request.json()) as { name: string; type: string; config?: unknown };
    const env = {
      id: `env_${Math.random().toString(36).slice(2, 8)}`,
      name: body.name,
      type: body.type || 'local',
      config: (body.config as Record<string, unknown>) ?? {},
      createdAt: now(),
      updatedAt: now(),
      archivedAt: null as number | null,
      apiKey: `ek_${Math.random().toString(36).slice(2, 12)}`,
    };
    environments.set(env.id, env);
    return HttpResponse.json(env);
  }),
  http.patch('/api/environments/:id', async ({ params, request }) => {
    const found = environments.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const body = (await request.json()) as { name?: string; config?: Record<string, unknown> };
    if (body.name !== undefined) found.name = body.name;
    if (body.config !== undefined) found.config = body.config;
    found.updatedAt = now();
    return HttpResponse.json(found);
  }),
  http.post('/api/environments/:id/archive', ({ params }) => {
    const found = environments.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    found.archivedAt = now();
    found.updatedAt = now();
    return HttpResponse.json(found);
  }),
  http.delete('/api/environments/:id', ({ params }) => {
    if (!environments.delete(String(params.id))) {
      return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    }
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/environments/:id/rotate-key', ({ params }) => {
    const found = environments.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json({
      ...found,
      apiKey: `ek_${Math.random().toString(36).slice(2, 12)}`,
      updatedAt: now(),
    });
  }),

  http.get('/api/sessions', ({ request }) => {
    const url = new URL(request.url);
    const agentId = url.searchParams.get('agentId');
    const status = (url.searchParams.get('status') || 'active').toLowerCase();
    let list = [...sessions.values()];
    if (agentId) list = list.filter((s) => s.agentId === agentId);
    if (status === 'active') list = list.filter((s) => s.status !== 'archived');
    else if (status === 'archived') list = list.filter((s) => s.status === 'archived');
    return HttpResponse.json(
      list.map(({ events: _e, seq: _s, ...rest }) => rest),
    );
  }),

  http.post('/api/sessions', async ({ request }) => {
    const body = (await request.json()) as {
      agent?: string | { id: string };
      agentId?: string;
      environmentId?: string;
    };
    // Reject mistaken Python-style agentId create body in mock to catch regressions.
    if (body.agentId && body.agent == null) {
      return HttpResponse.json(
        { error: { code: 'invalid_request_error', message: 'use agent, not agentId' } },
        { status: 400 },
      );
    }
    const agentId = typeof body.agent === 'string' ? body.agent : body.agent?.id;
    if (!agentId) {
      return HttpResponse.json({ message: 'agent required' }, { status: 400 });
    }
    const id = `sess_${Math.random().toString(36).slice(2, 10)}`;
    const session: MockSession = {
      id,
      agentId,
      environmentId: body.environmentId || 'env_local',
      status: 'created',
      createdAt: now(),
      updatedAt: now(),
      events: [],
      seq: 0,
    };
    sessions.set(id, session);
    pushEvent(session, 'session.status_created');
    const { events: _e, seq: _s, ...rest } = session;
    return HttpResponse.json(rest);
  }),

  http.get('/api/sessions/:id', ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const { events: _e, seq: _s, ...rest } = session;
    return HttpResponse.json(rest);
  }),

	http.post('/api/sessions/:id/archive', ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    session.status = 'archived';
    session.archivedAt = now();
    session.updatedAt = session.archivedAt;
    const { events: _e, seq: _s, ...rest } = session;
    return HttpResponse.json(rest);
  }),

  http.post('/api/sessions/:id/restore', ({ params }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    session.status = 'idle';
    session.archivedAt = null;
    session.updatedAt = now();
    const { events: _e, seq: _s, ...rest } = session;
    return HttpResponse.json(rest);
  }),

  http.patch('/api/sessions/:id', async ({ params, request }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const body = (await request.json()) as {
      agentOverrides?: Record<string, unknown> | null;
      memoryStoreIds?: string[];
      vaultIds?: string[];
    };
    if (body.agentOverrides !== undefined) {
      if (body.agentOverrides === null) {
        session.agentOverridesJson = null;
      } else {
        let merged: Record<string, unknown> = {};
        try {
          if (session.agentOverridesJson) {
            merged = JSON.parse(session.agentOverridesJson) as Record<string, unknown>;
          }
        } catch {
          merged = {};
        }
        for (const [k, v] of Object.entries(body.agentOverrides)) {
          if (v === null) delete merged[k];
          else merged[k] = v;
        }
        session.agentOverridesJson = JSON.stringify(merged);
      }
    }
    if (body.memoryStoreIds) session.memoryStoreIds = body.memoryStoreIds;
    if (body.vaultIds) session.vaultIds = body.vaultIds;
    session.updatedAt = Date.now();
    const { events: _e, seq: _s, ...rest } = session;
    return HttpResponse.json(rest);
  }),

  http.delete('/api/sessions/:id', ({ params }) => {
    sessions.delete(String(params.id));
    return new HttpResponse(null, { status: 204 });
  }),

  http.get('/api/sessions/:id/events', ({ params, request }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const url = new URL(request.url);
    const after = url.searchParams.get('after');
    const afterSeq = after != null ? Number(after) : undefined;
    // Cold start has no after; only filter when provided.
    const list =
      afterSeq != null && !Number.isNaN(afterSeq)
        ? session.events.filter((e) => e.seq > afterSeq)
        : session.events;
    return HttpResponse.json(list);
  }),

  http.post('/api/sessions/:id/events', async ({ params, request }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const body = (await request.json()) as {
      events: Array<{ type: string; payload?: Record<string, unknown> }>;
    };
    const recorded: SessionEvent[] = [];
    for (const inbound of body.events ?? []) {
      if (inbound.type === 'user.message') {
        const text = String(inbound.payload?.text ?? '');
        recorded.push(pushEvent(session, 'user.message', { text }));
        void runMockTurn(session, text);
      } else if (inbound.type === 'user.regenerate') {
        const lastUser = [...session.events].reverse().find((e) => e.type === 'user.message');
        const text = String(lastUser?.payload?.text ?? inbound.payload?.text ?? '');
        if (!text) {
          return HttpResponse.json(
            {
              type: 'error',
              error: {
                type: 'invalid_request_error',
                code: 'missing_user_message',
                message: 'user.regenerate requires a prior user.message',
              },
            },
            { status: 400 },
          );
        }
        recorded.push(pushEvent(session, 'user.regenerate', { text }));
        void runMockTurn(session, text, { regenerate: true });
      } else if (inbound.type === 'user.tool_confirmation') {
        // Require `allow` (not `confirmed`) — mirrors dataplane.
        const allow = inbound.payload?.allow === true;
        const toolUseId = String(
          inbound.payload?.tool_use_id ?? inbound.payload?.toolUseId ?? '',
        );
        recorded.push(pushEvent(session, 'user.tool_confirmation', inbound.payload ?? {}));
        if (allow) {
          pushEvent(session, 'agent.tool_result', {
            tool_use_id: toolUseId,
            output: 'mock write ok',
          });
          pushEvent(session, 'agent.message', { text: '已按确认执行工具。' });
          pushEvent(session, 'session.status_idle');
        } else {
          pushEvent(session, 'agent.message', { text: '已拒绝工具执行。' });
          pushEvent(session, 'session.status_idle');
        }
      } else if (inbound.type === 'user.interrupt') {
        recorded.push(pushEvent(session, 'user.interrupt', {}));
        pushEvent(session, 'session.interrupted');
        pushEvent(session, 'session.status_idle');
      } else {
        return HttpResponse.json(
          {
            type: 'error',
            error: {
              type: 'invalid_request_error',
              code: 'unknown_event_type',
              message: inbound.type,
            },
          },
          { status: 400 },
        );
      }
    }
    return HttpResponse.json(recorded);
  }),

  http.get('/api/sessions/:id/events/stream', ({ params, request }) => {
    const session = sessions.get(String(params.id));
    if (!session) return HttpResponse.json({ message: 'Not found' }, { status: 404 });

    if (forceDisconnectOnce) {
      forceDisconnectOnce = false;
      return HttpResponse.json({ message: 'mock disconnect' }, { status: 503 });
    }

    const url = new URL(request.url);
    const afterParam = url.searchParams.get('after');
    const afterSeq = afterParam != null ? Number(afterParam) : 0;

    const stream = new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        const send = (event: SessionEvent) => {
          if (event.type === 'event_start' || event.type === 'event_delta' || event.seq > afterSeq) {
            controller.enqueue(encoder.encode(encodeSse(event)));
          }
        };
        // Replay persisted events after cursor, then keep alive for live pushes.
        for (const event of session.events) {
          if (event.seq > afterSeq) {
            controller.enqueue(encoder.encode(encodeSse(event)));
          }
        }
        let waiters = streamWaiters.get(session.id);
        if (!waiters) {
          waiters = new Set();
          streamWaiters.set(session.id, waiters);
        }
        waiters.add(send);
        const heartbeat = setInterval(() => {
          controller.enqueue(encoder.encode(': ping\n\n'));
        }, 15000);
        const close = () => {
          clearInterval(heartbeat);
          waiters?.delete(send);
        };
        request.signal.addEventListener('abort', () => {
          close();
          try {
            controller.close();
          } catch {
            // ignore
          }
        });
      },
    });

    return new HttpResponse(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  }),

  // —— Phase B/C/D resource APIs (seed data) ——
  http.get('/api/workspaces', () => HttpResponse.json([...mockWorkspaces.values()])),
  http.post('/api/workspaces', async ({ request }) => {
    const body = (await request.json()) as { name?: string; description?: string };
    if (!body.name) {
      return HttpResponse.json({ message: 'name required' }, { status: 400 });
    }
    const created: MockWorkspaceRow = {
      id: `ws_${Math.random().toString(36).slice(2, 8)}`,
      name: body.name,
      description: body.description ?? '',
      version: 1,
      createdAt: now(),
      updatedAt: now(),
      skillCount: 0,
      mcpServers: [],
      tools: [],
    };
    mockWorkspaces.set(created.id, created);
    if (!librarySkills.has(created.id)) librarySkills.set(created.id, []);
    return HttpResponse.json(created);
  }),
  http.get('/api/workspaces/:id', ({ params }) => {
    const found = mockWorkspaces.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.patch('/api/workspaces/:id', async ({ params, request }) => {
    const found = mockWorkspaces.get(String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const body = (await request.json()) as {
      name?: string;
      description?: string;
      mcpServers?: MockMcpServer[];
      tools?: MockToolset[];
    };
    if (body.name !== undefined) found.name = body.name;
    if (body.description !== undefined) found.description = body.description;
    if (body.mcpServers !== undefined) found.mcpServers = body.mcpServers;
    if (body.tools !== undefined) found.tools = body.tools;
    found.version += 1;
    found.updatedAt = now();
    return HttpResponse.json(found);
  }),
  http.get('/api/workspaces/:id/skills', ({ params }) => {
    const id = String(params.id);
    return HttpResponse.json(librarySkills.get(id) ?? []);
  }),
  http.get('/api/workspaces/:id/skills/:name/download', ({ params }) => {
    const name = String(params.name);
    return HttpResponse.arrayBuffer(new Uint8Array([0]).buffer, {
      headers: {
        'Content-Type': 'application/x-tar',
        'Content-Disposition': `attachment; filename="${name}.tar"`,
      },
    });
  }),
  http.get('/api/workspaces/:id/skills/:name', ({ params }) => {
    const id = String(params.id);
    const name = String(params.name);
    const found = (librarySkills.get(id) ?? []).find(
      (s) => s.dirName === name || s.name === name,
    );
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json({
      name: found.name,
      description: found.description,
      markdown:
        librarySkillMarkdown.get(`${id}:${name}`) ??
        `# ${found.name}\n\n${found.description ?? '暂无描述'}`,
      resources: { 'references/readme.md': 'Example resource' },
    });
  }),
  http.post('/api/workspaces/:id/skills/import', async ({ params, request }) => {
    const id = String(params.id);
    const form = await request.formData();
    const folderFiles = form.getAll('files').filter((value): value is File => value instanceof File);
    const packed = form.get('file');
    let markdown = '';
    let fallback = 'skill';
    let resourceCount = 0;
    if (folderFiles.length > 0) {
      const skillFile = folderFiles.find((file) =>
        (file.webkitRelativePath || file.name).toUpperCase().endsWith('SKILL.MD'),
      );
      if (!skillFile) {
        return HttpResponse.json({ error: 'Folder must contain SKILL.md' }, { status: 422 });
      }
      markdown = await skillFile.text();
      const rel = skillFile.webkitRelativePath || skillFile.name;
      const root = rel.includes('/') ? rel.split('/')[0] : '';
      fallback = (root || 'skill').toLowerCase();
      resourceCount = Math.max(0, folderFiles.length - 1);
    } else if (packed instanceof File) {
      const fname = packed.name.toLowerCase();
      if (fname.endsWith('.zip') || fname.endsWith('.skill')) {
        return HttpResponse.json(
          { error: 'Archive must contain exactly one root or one-level SKILL.md' },
          { status: 422 },
        );
      }
      if (!fname.endsWith('.md')) {
        return HttpResponse.json(
          { error: 'Only .md, .zip and .skill files are supported' },
          { status: 422 },
        );
      }
      markdown = await packed.text();
      fallback = packed.name.replace(/\.md$/i, '').toLowerCase() || 'skill';
    } else {
      return HttpResponse.json({ error: 'No skill file selected' }, { status: 422 });
    }
    const frontName = markdown.match(/^---[\s\S]*?^name:\s*["']?([a-z0-9][a-z0-9-]*)["']?/m)?.[1];
    const name = frontName || fallback;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
      return HttpResponse.json(
        { error: 'Skill name must contain lowercase letters, digits and hyphens' },
        { status: 422 },
      );
    }
    librarySkillMarkdown.set(`${id}:${name}`, markdown);
    const lines = markdown.split('\n').map((line) => line.trim());
    const description = lines.find((line) => line && !line.startsWith('#') && !line.startsWith('-')) ?? null;
    const saved: MockWorkspaceSkill = {
      dirName: name,
      name,
      description,
      sizeBytes: markdown.length,
      resourceCount,
      hasReferences: folderFiles.some((file) =>
        (file.webkitRelativePath || file.name).includes('references/'),
      ),
      hasScripts: folderFiles.some((file) =>
        (file.webkitRelativePath || file.name).includes('scripts/'),
      ),
      origin: 'custom',
    };
    const current = librarySkills.get(id) ?? [];
    librarySkills.set(id, [...current.filter((s) => s.dirName !== name && s.name !== name), saved]);
    return HttpResponse.json(saved, { status: 201 });
  }),
  http.put('/api/workspaces/:id/skills/:name', async ({ params, request }) => {
    const id = String(params.id);
    const name = String(params.name);
    const body = (await request.json()) as { markdown?: string; resources?: Record<string, string> };
    if (!body.markdown) {
      return HttpResponse.json({ message: 'markdown required' }, { status: 400 });
    }
    librarySkillMarkdown.set(`${id}:${name}`, body.markdown);
    const lines = body.markdown.split('\n').map((line) => line.trim());
    const description = lines.find((line) => line && !line.startsWith('#')) ?? null;
    const saved: MockWorkspaceSkill = {
      dirName: name,
      name,
      description,
      sizeBytes: body.markdown.length,
      resourceCount: Object.keys(body.resources ?? {}).length,
      hasReferences: false,
      hasScripts: false,
      origin: 'custom',
    };
    const current = librarySkills.get(id) ?? [];
    librarySkills.set(id, [...current.filter((s) => s.dirName !== name && s.name !== name), saved]);
    return HttpResponse.json(saved);
  }),
  http.delete('/api/workspaces/:id/skills/:name', ({ params }) => {
    const id = String(params.id);
    const name = String(params.name);
    const current = librarySkills.get(id) ?? [];
    librarySkills.set(
      id,
      current.filter((s) => s.dirName !== name && s.name !== name),
    );
    librarySkillMarkdown.delete(`${id}:${name}`);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/agents/:id/skills/workspace', () => HttpResponse.json(agentSkills)),
  http.get('/api/agents/:id/skills/workspace/:name', ({ params }) => {
    const name = String(params.name);
    const found = agentSkills.find((s) => s.name === name);
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json({
      name: found.name,
      description: found.description,
      markdown: skillMarkdown.get(name) ?? `# ${name}\n\n${found.description ?? ''}`,
      resources: {},
    });
  }),
  http.put('/api/agents/:id/skills/workspace/:name', async ({ params, request }) => {
    const name = String(params.name);
    const body = (await request.json()) as {
      markdown?: string;
      resources?: Record<string, string>;
    };
    if (!body.markdown) {
      return HttpResponse.json({ message: 'markdown required' }, { status: 400 });
    }
    skillMarkdown.set(name, body.markdown);
    // Mirror the server: the first markdown heading (or the path name) is the title,
    // and the first non-heading line becomes the description.
    const lines = body.markdown.split('\n').map((line) => line.trim());
    const description = lines.find((line) => line && !line.startsWith('#')) ?? null;
    const saved: MockWorkspaceSkill = {
      dirName: name,
      name,
      description,
      sizeBytes: body.markdown.length,
      resourceCount: Object.keys(body.resources ?? {}).length,
      hasReferences: false,
      hasScripts: false,
      origin: 'custom',
    };
    agentSkills = [...agentSkills.filter((s) => s.name !== name), saved];
    return HttpResponse.json(saved);
  }),
  http.delete('/api/agents/:id/skills/workspace/:name', ({ params }) => {
    const name = String(params.name);
    agentSkills = agentSkills.filter((s) => s.name !== name);
    skillMarkdown.delete(name);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/agents/:id/workspace', ({ params }) =>
    HttpResponse.json({
      agentId: String(params.id),
      workspacePath: `/tmp/mock/${params.id}`,
      exists: true,
      agentsMdExists: true,
      memoryMdExists: false,
      skillCount: 1,
      subagentCount: 0,
      dailyMemoryCount: 0,
    }),
  ),
  http.get('/api/agents/:id/workspace/files', () =>
    HttpResponse.json([
      { name: 'uploads', path: 'uploads', type: 'dir', children: [] },
    ]),
  ),
  http.get('/api/agents/:id/workspace/file', () =>
    new HttpResponse('mock file content', {
      headers: { 'Content-Type': 'text/plain' },
    }),
  ),
  http.put('/api/agents/:id/workspace/file', () =>
    new HttpResponse(null, { status: 204 }),
  ),
  http.post('/api/agents/:id/workspace/upload', async () => {
    await delay(50);
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/channels', () =>
    HttpResponse.json([
      {
        channelId: 'ch_demo',
        type: 'feishu',
        dmScope: 'per_user',
        defaultAgentId: 'agt_demo',
        disabled: false,
        started: true,
      },
    ]),
  ),
  http.get('/api/channels/types', () =>
    HttpResponse.json([
      {
        type: 'feishu',
        label: '飞书',
        transport: 'websocket',
        fields: [],
      },
    ]),
  ),
  http.get('/api/channels/:id', ({ params }) =>
    HttpResponse.json({
      channelId: String(params.id),
      type: 'feishu',
      dmScope: 'per_user',
      defaultAgentId: 'agt_demo',
      disabled: false,
      started: true,
      lastError: null,
      properties: { appId: 'cli_mock' },
      bindings: [{ agentId: 'agt_demo', peer: 'user_1' }],
    }),
  ),
  http.post('/api/channels/:id/enable', () => new HttpResponse(null, { status: 204 })),
  http.post('/api/channels/:id/disable', () => new HttpResponse(null, { status: 204 })),
  http.get('/api/deployments', () =>
    HttpResponse.json([
      {
        id: 'dep_demo',
        name: 'Demo Cron',
        agentId: 'agt_demo',
        environmentId: 'env_local',
        triggerType: 'cron',
        cronExpression: '0 9 * * *',
        enabled: true,
        createdAt: now(),
        updatedAt: now(),
      },
    ]),
  ),
  http.post('/api/deployments', async ({ request }) => {
    const body = (await request.json()) as {
      name: string;
      agentId: string;
      environmentId?: string;
      triggerType: string;
      cronExpression?: string;
    };
    return HttpResponse.json({
      id: `dep_${now()}`,
      name: body.name,
      agentId: body.agentId,
      environmentId: body.environmentId || 'env_local',
      triggerType: body.triggerType,
      cronExpression: body.cronExpression ?? null,
      enabled: true,
      createdAt: now(),
      updatedAt: now(),
    });
  }),
  http.post('/api/deployments/:id/run', ({ params }) =>
    HttpResponse.json({
      id: String(params.id),
      name: 'Demo Cron',
      agentId: 'agt_demo',
      environmentId: 'env_local',
      triggerType: 'cron',
      enabled: true,
      lastRunAt: now(),
      lastStatus: 'running',
      createdAt: now(),
      updatedAt: now(),
    }),
  ),
  http.post('/api/deployments/:id/pause', ({ params }) =>
    HttpResponse.json({
      id: String(params.id),
      name: 'Demo Cron',
      agentId: 'agt_demo',
      environmentId: 'env_local',
      triggerType: 'cron',
      enabled: false,
      createdAt: now(),
      updatedAt: now(),
    }),
  ),
  http.post('/api/deployments/:id/unpause', ({ params }) =>
    HttpResponse.json({
      id: String(params.id),
      name: 'Demo Cron',
      agentId: 'agt_demo',
      environmentId: 'env_local',
      triggerType: 'cron',
      enabled: true,
      createdAt: now(),
      updatedAt: now(),
    }),
  ),
  http.post('/api/deployments/:id/archive', ({ params }) =>
    HttpResponse.json({
      id: String(params.id),
      name: 'Demo Cron',
      agentId: 'agt_demo',
      environmentId: 'env_local',
      triggerType: 'cron',
      enabled: false,
      archivedAt: now(),
      createdAt: now(),
      updatedAt: now(),
    }),
  ),
  http.get('/api/vaults', () =>
    HttpResponse.json([
      {
        id: 'vault_demo',
        displayName: 'Demo Vault',
        createdAt: now(),
        updatedAt: now(),
      },
    ]),
  ),
  http.post('/api/vaults', async ({ request }) => {
    const body = (await request.json()) as { displayName?: string };
    return HttpResponse.json({
      id: `vault_${now()}`,
      displayName: body.displayName || 'Vault',
      createdAt: now(),
      updatedAt: now(),
    });
  }),
  http.get('/api/vaults/:id/credentials', () =>
    HttpResponse.json([
      {
        id: 'cred_demo',
        type: 'openai',
        label: 'Mock OpenAI',
        target: 'default',
        createdAt: now(),
      },
    ]),
  ),
  http.post('/api/vaults/:id/credentials', async ({ request }) => {
    const body = (await request.json()) as {
      type: string;
      label: string;
      target: string;
    };
    return HttpResponse.json({
      id: `cred_${now()}`,
      type: body.type,
      label: body.label,
      target: body.target,
      createdAt: now(),
    });
  }),
  http.delete('/api/vaults/:vid/credentials/:cid', () =>
    new HttpResponse(null, { status: 204 }),
  ),

  // —— Marketplaces / skill install ——
  http.get('/api/marketplaces', () => HttpResponse.json(marketplaces)),
  http.post('/api/marketplaces', async ({ request }) => {
    const body = (await request.json()) as {
      name?: string;
      type?: string;
      config?: Record<string, unknown>;
    };
    if (!body.name) {
      return HttpResponse.json({ message: 'name required' }, { status: 400 });
    }
    const created: MockMarketplace = {
      id: `mkt_${Math.random().toString(36).slice(2, 8)}`,
      name: body.name,
      type: body.type || 'git',
      config: body.config ?? {},
      enabled: true,
      ownerId: 'u_admin',
      createdAt: now(),
      updatedAt: now(),
    };
    marketplaces = [...marketplaces, created];
    return HttpResponse.json(created);
  }),
  http.get('/api/marketplaces/:id', ({ params }) => {
    const found = marketplaces.find((m) => m.id === String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json(found);
  }),
  http.delete('/api/marketplaces/:id', ({ params }) => {
    marketplaces = marketplaces.filter((m) => m.id !== String(params.id));
    return new HttpResponse(null, { status: 204 });
  }),
  http.get('/api/marketplaces/:id/skills', ({ request, params }) => {
    const found = marketplaces.find((m) => m.id === String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    const items = q
      ? DEFAULT_MARKET_SKILLS.filter(
          (skill) =>
            skill.name.toLowerCase().includes(q) ||
            (skill.description ?? '').toLowerCase().includes(q),
        )
      : DEFAULT_MARKET_SKILLS;
    return HttpResponse.json({ items, nextCursor: null });
  }),
  http.post('/api/agents/:id/skills/workspace/marketplace-install', async ({ request }) => {
    const body = (await request.json()) as { marketplaceId?: string; skillName?: string };
    if (!body.marketplaceId || !body.skillName) {
      return HttpResponse.json(
        { message: 'marketplaceId and skillName required' },
        { status: 400 },
      );
    }
    const installed: MockWorkspaceSkill = {
      dirName: body.skillName,
      name: body.skillName,
      description:
        DEFAULT_MARKET_SKILLS.find((s) => s.name === body.skillName)?.description ?? null,
      sizeBytes: 2048,
      resourceCount: 2,
      hasReferences: false,
      hasScripts: false,
      origin: 'marketplace',
    };
    agentSkills = [...agentSkills.filter((s) => s.name !== installed.name), installed];
    return HttpResponse.json(installed);
  }),
  http.post('/api/workspaces/:id/skills/marketplace-install', async ({ params, request }) => {
    const id = String(params.id);
    const body = (await request.json()) as { skillName?: string; marketplaceId?: string };
    if (!body.skillName) {
      return HttpResponse.json({ message: 'skillName required' }, { status: 400 });
    }
    const installed: MockWorkspaceSkill = {
      dirName: body.skillName,
      name: body.skillName,
      description:
        DEFAULT_MARKET_SKILLS.find((s) => s.name === body.skillName)?.description ?? null,
      sizeBytes: 2048,
      resourceCount: 2,
      hasReferences: false,
      hasScripts: false,
      origin: 'marketplace',
      marketplace: {
        repoType: 'git',
        repoLocation: body.marketplaceId || 'mkt',
        originalName: body.skillName,
        installedAt: new Date().toISOString(),
      },
    };
    const current = librarySkills.get(id) ?? [];
    librarySkills.set(
      id,
      [...current.filter((s) => s.dirName !== installed.dirName), installed],
    );
    return HttpResponse.json({ installed, origin: 'marketplace' });
  }),

  // —— MCP catalog / agent MCP servers ——
  http.get('/api/toolsets/mcp-catalog', () =>
    HttpResponse.json([
      {
        id: 'github',
        name: 'GitHub',
        description: 'Issues, pull requests, and repository metadata.',
        transport: 'streamable-http',
        url: 'https://api.githubcopilot.com/mcp/',
        docsUrl: 'https://github.com/github/github-mcp-server',
        requiredEnv: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
      },
      {
        id: 'brave-search',
        name: 'Brave Search',
        description: 'Web search via Brave Search MCP server.',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-brave-search'],
        requiredEnv: ['BRAVE_API_KEY'],
      },
    ]),
  ),
  http.get('/api/agents/:id/tools/catalog/mcp-servers', () => HttpResponse.json([])),
  http.post('/api/agents/:id/mcp-servers', async ({ request }) => {
    const body = (await request.json()) as MockMcpServer & { baseVersion?: number };
    if (body.baseVersion != null && body.baseVersion !== mockAgent.version) {
      return HttpResponse.json(
        { error: { code: 'version_conflict', message: 'stale agent version' } },
        { status: 409 },
      );
    }
    const { baseVersion: _baseVersion, ...server } = body;
    mockAgent.mcpServers = [
      ...mockAgent.mcpServers.filter((s) => s.name !== server.name),
      server,
    ];
    mockAgent.tools = [
      ...mockAgent.tools.filter(
        (t) => !(t.type === 'mcp_toolset' && t.mcpServerName === server.name),
      ),
      {
        type: 'mcp_toolset',
        mcpServerName: server.name,
        defaultConfig: { enabled: true, permissionPolicy: { type: 'always_allow' } },
      },
    ];
    mockAgent.version += 1;
    return HttpResponse.json(mockAgent);
  }),
  http.put('/api/agents/:id/mcp-servers/:name', async ({ params, request }) => {
    const name = String(params.name);
    const body = (await request.json()) as MockMcpServer & { baseVersion?: number };
    const { baseVersion: _baseVersion, ...server } = body;
    mockAgent.mcpServers = mockAgent.mcpServers.map((s) =>
      s.name === name ? { ...s, ...server, name } : s,
    );
    mockAgent.version += 1;
    return HttpResponse.json(mockAgent);
  }),
  http.delete('/api/agents/:id/mcp-servers/:name', ({ params }) => {
    const name = String(params.name);
    mockAgent.mcpServers = mockAgent.mcpServers.filter((s) => s.name !== name);
    mockAgent.tools = mockAgent.tools.filter(
      (t) => !(t.type === 'mcp_toolset' && t.mcpServerName === name),
    );
    mockAgent.version += 1;
    return new HttpResponse(null, { status: 204 });
  }),

  // —— Endpoints (credentials) + model catalog ——
  http.get('/api/credential-schemas', () =>
    HttpResponse.json([
      {
        type: 'dashscope',
        label: '百炼 DashScope',
        requiresBaseUrl: false,
        fields: [{ name: 'secret', label: 'API Key', required: true, secret: true }],
      },
      {
        type: 'openai_compatible',
        label: 'OpenAI 兼容',
        requiresBaseUrl: true,
        fields: [
          { name: 'secret', label: 'API Key', required: true, secret: true },
          { name: 'baseUrl', label: 'Base URL', required: true },
        ],
      },
    ]),
  ),
  http.get('/api/credentials', () => HttpResponse.json(credentials)),
  http.post('/api/credentials', async ({ request }) => {
    const body = (await request.json()) as {
      type?: string;
      label?: string;
      secret?: string;
      baseUrl?: string;
    };
    if (!body.type || !body.label || !body.secret) {
      return HttpResponse.json(
        { message: 'type, label and secret required' },
        { status: 400 },
      );
    }
    const created: MockCredential = {
      id: `cred_${Math.random().toString(36).slice(2, 8)}`,
      type: body.type,
      label: body.label,
      baseUrl: body.baseUrl ?? null,
      hasSecret: true,
      maskedSecret: `${body.secret.slice(0, 3)}****${body.secret.slice(-4)}`,
      models: [],
      createdAt: now(),
      updatedAt: now(),
    };
    credentials = [...credentials, created];
    return HttpResponse.json(created);
  }),
  http.patch('/api/credentials/:id', async ({ params, request }) => {
    const body = (await request.json()) as {
      label?: string;
      secret?: string;
      baseUrl?: string | null;
      models?: string[];
    };
    const found = credentials.find((c) => c.id === String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    const patched: MockCredential = {
      ...found,
      label: body.label ?? found.label,
      baseUrl: body.baseUrl !== undefined ? body.baseUrl : found.baseUrl,
      models: body.models ?? found.models,
      maskedSecret: body.secret
        ? `${body.secret.slice(0, 3)}****${body.secret.slice(-4)}`
        : found.maskedSecret,
      updatedAt: now(),
    };
    credentials = credentials.map((c) => (c.id === patched.id ? patched : c));
    return HttpResponse.json(patched);
  }),
  http.delete('/api/credentials/:id', ({ params }) => {
    credentials = credentials.filter((c) => c.id !== String(params.id));
    return new HttpResponse(null, { status: 204 });
  }),
  http.post('/api/credentials/:id/validate', ({ params }) => {
    const found = credentials.find((c) => c.id === String(params.id));
    if (!found) return HttpResponse.json({ message: 'Not found' }, { status: 404 });
    return HttpResponse.json({
      ok: true,
      checks: { decrypt: 'ok', endpoint: 'ok', modelCount: 2 },
      checkedAt: Date.now(),
    });
  }),
  http.get('/api/models', ({ request }) => {
    const credentialId = new URL(request.url).searchParams.get('credentialId') ?? '';
    const found = credentials.find((c) => c.id === credentialId);
    if (!found) {
      return HttpResponse.json({ message: 'credentialId required' }, { status: 400 });
    }
    const haystack = (found.baseUrl ?? '').toLowerCase();
    const models =
      found.type === 'dashscope'
        ? [
            { id: 'qwen-plus', name: 'qwen-plus' },
            { id: 'qwen-flash', name: 'qwen-flash' },
          ]
        : haystack.includes('deepseek.com')
          ? [
              { id: 'deepseek-chat', name: 'deepseek-chat' },
              { id: 'deepseek-reasoner', name: 'deepseek-reasoner' },
              { id: 'deepseek-v4-flash', name: 'deepseek-v4-flash' },
            ]
          : [{ id: 'gpt-4o-mini', name: 'gpt-4o-mini' }];
    return HttpResponse.json({
      provider: found.type,
      credentialId,
      source: 'static',
      models,
      warning: null,
    });
  }),
];
