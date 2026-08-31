# client-2（纯 Java Service 前端）

从 Python 仓库 `web/clients/client-2` **只读复制**而来，**不回写** Python 源仓库。

原则：

- 协议/业务：仅 Java Service（`packages/api/src/java/*`，`@web/api` 只导出 Java）
- 认证：Bearer JWT（无 Python 用户头）
- 前端展示的能力必须有后端契约；无契约显示 Unsupported / 即将支持
- **不能说与 Python 版完整对齐**

## 开发

```bash
cd agentscope-service/client-2
npm install
npm run dev
```

- 端口 **5177**（workbench 占 5176）
- `/api` 代理到 `http://localhost:8080`

### Mock vs API（分开验收）

| 模式 | 如何进入 | 说明 |
|------|----------|------|
| **Mock** | 设置 →「Mock 演示」 | MSW `javaHandlers` 固定种子；**无需登录**；重置用设置里「重置 Mock」 |
| **API** | 设置 →「真实 API」+ `/login` | Gateway `:8080`，默认 `admin` / `admin`，JWT |

不要用 Mock 聊天结果当作真实协议验收。

## 能力矩阵

状态含义：

- **可用**：前端可操作 + 后端契约 + Mock/API 可走通
- **半成品**：有入口，能力不全；完整配置可能需官方 Console
- **Unsupported**：明确降级，不伪造旧 Python 请求
- **一期不做**：PRD 明确推迟（M3–M6 等）

| 模块 | 状态 | 说明 |
|------|------|------|
| 登录 / JWT | 可用 | Gateway Bearer |
| 专家「我的」CRUD | 可用 | 创建、编辑、归档；乐观锁；删除会清理专属 Workspace；创建失败仅回滚本次新建目录 |
| 专家分享 / 克隆 / 版本只读 | 半成品 | RUN 可开会话；EDIT 仅可改非敏感字段（服务端合并）；共享 MCP 强脱敏；跨用户 clone 白名单复制；资源绑定须归属运行用户 |
| 专家发现（分享给我的） | 可用 | `GET /api/agents?visibility=shared` |
| Chat 协议（历史 + SSE + HITL + Interrupt） | 可用 | DTO/事件映射完整；**真实模型 E2E 另见检查清单** |
| Session 选模 / 附件 / `$` Skill 文本 | 可用 | 附件走 agent workspace；禁止 `/api/files`；`modelName` 优先 Session override / 固定版本快照 |
| Skill 个人库 | 可用 | 上传、安装、绑定、物化、补偿 |
| SkillHub 发布 / 组织市场 / 审核 / 版本实体 | 一期不做 | M3；UI 可浏览市场，组织安装按钮禁用 |
| MCP 个人库 + Agent RMW | 可用 | `baseVersion` / 409 |
| MCP 组织共享 / 发布 | 一期不做 | |
| 端点 Credential | 可用 | 创建、编辑、轮换密钥、删除、模型目录 |
| Environment | 半成品 | local 创建 / 改名 / 归档 / 轮换；`apiKey` 仅 create/rotate 返回；docker/remote 请用 Console |
| 真实 History（Session 列表） | 半成品 | 元数据列表 + 归档/恢复 + 归档只读回放；无摘要/分页对齐 Python |
| 频道 Channel | 半成品 | 列表 / 启停；创建编辑请用 Console；企业 IM 一期不做 |
| 定时计划 Deployment | 半成品 | 创建/运行/暂停/归档已有；完整编辑/日历一期不做 |
| 知识库 | Unsupported | 无等价文档索引 API |
| Memory UI | 一期不做 | M4；后端有 memory-stores，前端不接 |
| 拓扑 / 算子 / 沙箱 | 一期不做 | M5 |
| Tenant / Organization / 统一 ACL | 一期不做 | M6 |

## 阶段说明（迁移任务 ≠ 产品完成）

| 标签 | 含义 |
|------|------|
| P0 / P2 / P3 | 某次 Java 迁移与页面收口任务，**不代表**产品已对齐 Python 或 PRD |
| 底座收口 | 本文能力矩阵中的「可用」项 |
| M3–M6 | PRD 后续：SkillHub 平台化、KB/Memory、Workbench、企业治理 |

## 聊天行为

| 能力 | 行为 |
|------|------|
| 附件 | `POST /api/agents/{id}/workspace/upload`；正文含 `附件：相对路径`；**禁止** `/api/files` |
| Composer `$` | `使用技能：name` + 正文；**禁止** `invoked_skill_ids` |
| ConfirmCard / Stop | 保留 HITL / interrupt |
| 刷新恢复 | 进入 `/chat/:agentId/:sessionId` → `listEvents` + SSE `after=seq` |
| 顶部模型名 | Session override → `effectiveModel`（服务端解析固定版本）→ Agent head；切换 Session 有请求序号防竞态 |
| 知识库路由 | UnsupportedPage |

Agent 级文件 API 用 **`agentWorkspaceApi`**；列表用的 **`javaWorkspaceApi`** 分离。

## 真实模型检查清单（有 Key 才跑，不标「代码已完成」）

1. DashScope / OpenAI-compatible 一轮 turn 成功
2. thinking / message delta 正确
3. 工具调用成功
4. HITL 确认后继续
5. Interrupt 终止真实执行
6. SSE 断线重连不漏不重
7. 删除 Credential 后错误事件符合契约
8. 浏览器刷新后 Session 完整恢复

## 脚本

```bash
npm test
npm run build
```

验收（排除前端路由假阳性，如 `/chat/:agentId`）：

```bash
rg -n "X-User-ID|getUserId|setUserId|system_prompt|agentApi|sessionApi|chatApi|knowledgeBaseApi|workspaceApi|credentialApi|scheduleApi|hubApi|agent_id|onExternalContinue|onSubagentConfirm|invoked_skill_ids|turnPath" \
  src packages/api/src

rg -n "['\"]/chat/" packages/api/src

rg -n "invoked_skill_ids|/api/files|fileProcessor|X-User-ID|/chat/" \
  src packages/api/src
```

其中 `/chat/` 只检查 API 请求路径；允许 React 路由字符串。`fileProcessor` 作为 Composer prop 名可保留，但不得调用 `/api/files`。

协议目标是 **client-2 产品体验 + Java 官方 API**，不是搬运 Python 后端契约。
