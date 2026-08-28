/*
 * Copyright 2024-2026 the original author or authors.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { getToken } from './auth';
import { readApiError } from './http';

export type ShareTier = 'CLONE' | 'RUN' | 'EDIT';

export interface PermissionPolicy {
  type: 'always_allow' | 'always_ask' | 'deny' | string;
}

export interface ToolDefaultConfig {
  enabled?: boolean;
  permissionPolicy?: PermissionPolicy;
}

export interface ToolConfigEntry {
  name: string;
  enabled?: boolean;
  permissionPolicy?: PermissionPolicy;
}

export interface AgentToolset {
  type: 'agent_toolset' | 'mcp_toolset' | string;
  defaultConfig?: ToolDefaultConfig;
  configs?: ToolConfigEntry[];
  mcpServerName?: string;
}

export interface McpServerSpec {
  name: string;
  type?: string;
  url?: string;
  transport?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  queryParams?: Record<string, string>;
  enableTools?: string[];
  timeout?: string;
}

export interface SkillRef {
  type?: string;
  name?: string;
  id?: string;
  version?: string;
}

/** Official AgentDefinition — use `id` / `system` / `tools[]` / epoch ms. */
export interface AgentDefinition {
  id: string;
  name: string;
  description?: string;
  system?: string;
  model?: string;
  maxIters?: number;
  tools?: AgentToolset[];
  mcpServers?: McpServerSpec[];
  skills?: SkillRef[];
  scope?: 'global' | 'user';
  ownerId?: string;
  createdAt: number;
  updatedAt: number;
  defaultEnvironmentId?: string | null;
  defaultVaultIds?: string[];
  defaultMemoryStoreIds?: string[];
  tierForCurrentUser?: ShareTier;
  version?: number;
  archivedAt?: number | null;
}

function authHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getToken()}`,
  };
}

export async function listAgents(): Promise<AgentDefinition[]> {
  const res = await fetch('/api/agents', { headers: authHeaders() });
  if (!res.ok) throw await readApiError(res, 'Failed to list agents');
  return res.json();
}

export async function getAgent(id: string): Promise<AgentDefinition> {
  const res = await fetch(`/api/agents/${encodeURIComponent(id)}`, { headers: authHeaders() });
  if (!res.ok) throw await readApiError(res, 'Failed to load agent');
  return res.json();
}
