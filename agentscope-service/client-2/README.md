# client-2（纯 Java Service 前端）

从 Python 仓库 `web/clients/client-2` **只读复制**而来，**不回写** Python 源仓库（`/Users/constanjin/Desktop/AgentScope`）。

原则：**先迁数据契约与页面依赖，再删 Python 模块**；保留成熟聊天 UI（Timeline / Composer / ConfirmCard），缺失能力保留入口并显式降级。

- 视觉/交互：尽量 1:1
- 协议/业务：仅 Java Service（`packages/api/src/java/*`，`@web/api` 只导出 Java）
- 认证：Bearer JWT（无 Python 用户头）

> **阶段性说明：** P0 + P2 + P3 已完成；**P1 真实模型聊天 E2E 搁置**。Skill / MCP / 端点·模型 CP 能力已接；**专家页**已支持创建/编辑/归档与绑定摘要，**Skill Hub** 支持目录/上传/安装/绑定/解绑（MarketplaceShell）。

## 开发

```bash
cd agentscope-service/client-2
npm install
npm run dev
```

- 端口 **5177**（workbench 占 5176）
- `/api` 代理到 `http://localhost:8080`

### Skill / MCP / 端点

| 页 | 行为 |
|----|------|
| Skill | Marketplace 目录 + 已安装/已绑定双状态；`marketplace-install` |
| MCP | 平台目录 + Agent 绑定（`/api/agents/:id/mcp-servers`，需 `baseVersion`） |
| 端点 | `/api/credentials`（默认 Vault）；选中后拉 `/api/models?credentialId=` |
| 聊天 | `SessionModelPicker` → PATCH session `agentOverrides.modelBinding` |

### Mock vs API（分开验收）

| 模式 | 如何进入 | 说明 |
|------|----------|------|
| **Mock** | 设置 →「Mock 演示」 | MSW `javaHandlers` 固定种子；**无需登录**；重置用设置里「重置 Mock」→ `resetJavaMockData` |
| **API** | 设置 →「真实 API」+ `/login` | Gateway `:8080`，默认 `admin` / `admin`，JWT |

不要用 Mock 聊天结果当作真实协议验收。真实 turn / HITL 属于搁置中的 P1。

## 脚本

```bash
npm test
npm run build
```

验收（排除前端路由假阳性，如 `/chat/:agentId`）：

```bash
rg -n "X-User-ID|getUserId|setUserId|system_prompt|agentApi|sessionApi|chatApi|knowledgeBaseApi|workspaceApi|credentialApi|scheduleApi|hubApi|agent_id|onExternalContinue|onSubagentConfirm|invoked_skill_ids|turnPath" \
  src packages/api/src

# Python /chat/ API（排除路由）：
rg -n "['\"]/chat/" packages/api/src

# P2 契约锁定：
rg -n "invoked_skill_ids|/api/files|fileProcessor|X-User-ID|/chat/" \
  src packages/api/src
```

其中 `/chat/` 只检查 API 请求路径；允许 React 路由字符串（如 `/chat/:agentId`）。`fileProcessor` 作为 Composer prop 名可保留，但不得调用 `/api/files` 或 Python 上传语义。

## 聊天行为（P2）

| 能力 | 行为 |
|------|------|
| 附件 | 上传到 `POST /api/agents/{id}/workspace/upload`（FormData）；发送正文含 `附件：相对路径`；失败可重试；**禁止** `/api/files` |
| Composer `$` | 选中 skill 后发送形态为 `使用技能：name` + 用户正文；chip 发送后清空；**禁止** `invoked_skill_ids` |
| ConfirmCard / Stop | 保留（HITL / interrupt）；真实模型验证属 P1 |
| 知识库路由 | `UnsupportedPage`（无伪造 KB） |

Agent 级文件 API 使用 **`agentWorkspaceApi`**（`/api/agents/{id}/workspace/*`），与列表用的 **`javaWorkspaceApi`**（`/api/workspaces`）分离。

## 阶段范围

| 阶段 | 状态 | 内容 |
|------|------|------|
| P0 | **已完成** | 纯 Java API、ViewModel、路由、聊天语义收口、Mock/JWT 拆分；Mock 三视口截图见 `docs/visual-baseline/` |
| P1 | **搁置** | 协议路径 1–9 已过；真实 thinking/message/工具/HITL/interrupt/SSE 与浏览器聊天 E2E 待模型 Key |
| P2 | **已完成** | Agent workspace 附件；`$` 可见文本 skill；Channel 详情；Deployment 创建/运行/暂停/归档；Vault 凭证；MCP `mcp_toolset` 只读 |
| P3 | **已完成（阶段性）** | 非聊天路由 `React.lazy` + 统一 Suspense；本 README；**非**原始完整任务终点 |

## 明确不与 Python 1:1 对齐 / 仍未覆盖

- **知识库**：仅有 memory-stores，无文档分块/检索 UI
- **Regenerate / turn_path**：Session 事件协议无 regenerate
- **Team 钻取**：Console 编排语义不同
- **Agent 完整编辑器**：请用官方 Console；本副本只读列表
- **真实模型 turn / Harness 文档与 Web 工具深度能力**：属 P1 / 后续

协议目标是 **client-2 产品体验 + Java 官方 API**，不是搬运 Python 后端契约。
