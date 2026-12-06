---
title: "ADR-0003: Wave 1 五泳道并行边界、space. 共创权限豁免与零常驻只读 MCP 形态"
date: 2026-12-06
status: accepted
decision-makers: Harbor Owner
supersedes: "Partial amendment to docs/specs/2026-12-02-harbor-design.md (§3.3 partner edit/delete scope) and durable waiver of Security Audit #1 author-only write restriction"
---

# ADR-0003: Wave 1 五泳道并行边界、space. 共创权限豁免与零常驻只读 MCP 形态

## 1. Context and Problem Statement

Harbor 已完成 M1、M2、M2.5 基础护栏、全站建筑底图 0px 视觉重构以及安全审计整改（`#6`–`#10`）。在盘点代码、功能与安全未办项后，出现三个需要前置拍板的架构与契约决策：

1. **共创权限与安全审计整改冲突**：`#6` 为修复安全审计 #1（跨账号 IDOR）在 `PATCH/DELETE /api/v1/artworks/:id` 强制要求 `existing.AuthorID == sess.UserID`，但 `GET /api/v1/artworks` 面向两人共创工作台返回全站作品且未返回 `author_id`，导致 `space.` 内任一方点击另一方上传作品的编辑/切换可见性/删除按钮时触发 `404`。
2. **蜂群并行开发的文件冲突边界**：接下来需要并行推进安全/代码/工作室收口（A）、云原生 k8s 演练（C1）与只读运维 MCP（B），而 M3 私密空间深化（C2）会与 A 共同触碰 `server/migrations/`、`sqlc` 生成物、`router.go`、`http.conf.template` 与 `SpaceApp.tsx`。
3. **只读运维 MCP 运行形态（细化 ADR-0002 维度 F）**：在 VPS1 2C4G 单机内存余量有限的前提下，需确定只读 MCP 的实现语言、传输方式与依赖边界，同时保证与后端收口泳道零文件冲突。

## 2. Decision Drivers

- **真实 2 人共创体验优先**：`space.` 严格闭环于白名单 `owner` + `partner` 两人（无公开注册），双方需要共同策展 `art.` 与维护私密草稿，不应因单人作者隔离阻断日常协作。
- **零冲突蜂群并行**：同一波次内各并行泳道应具备互斥的物理目录/文件写边界，避免共享迁移号、`sqlc` 全局重生成或路由冲突。
- **2C4G 零常驻内存与 Ladder of Reuse**：拒绝为低频运维工具引入常驻守护进程或第二套运行时；优先复用现有 Go 工具链与标准库。
- **物理安全底线不可退让**：豁免作者维度隔离不得削弱未鉴权拦截、`owner` 独占审计日志、`X-Accel-Redirect` 私密隔离、同源/Cookie 边界或数据库 `harbor_ro` 物理只读边界。

## 3. Considered Options

### 维度 A：`space.` 作品编辑与删除权限模型（修订设计书 §3.3 并豁免安全审计 #1）
- **Option A1（选定）：白名单共创共享编辑/删除权 + 持久安全豁免 + 审计追溯 + 删除二次确认**
  - `owner` 与 `partner` 均可编辑、切换可见性与删除 `space.` 内的任意作品；保留 `RequireAuth`、`WithArtworkTx` 行锁、`audit_logs` 记录真实 `actor_id`（并记录原 `author_id`）、认证接口下发 `author_id`、前端强制删除二次确认。
  - **Pros**：完全匹配 2 人共同策展的真实工作流，彻底消除 404 断层。
  - **Cons**：显式放宽了安全审计 #1 的跨账号写入隔离（若 `partner` 凭据泄露，破坏面覆盖 `owner` 作品）。
- **Option A2（弃用）：`owner` 可管理全站、`partner` 仅限改删本人作品（或双方严格作者隔离）**
  - **Pros**：保持最小权限原则，单账号泄露影响面更小。
  - **Cons**：`partner` 无法直接协助调整或清理 `owner` 上传的共创素材，两人协作存在额外摩擦。

### 维度 B：Wave 1 / Wave 2 并行波次划分
- **Option B1（选定）：Wave 1 五泳道零冲突并行（A 拆 3 路 + M4 `deploy/k8s/` + B 只读 MCP）；Wave 2 集中实施 M3 私密空间深化**
  - **Pros**：Wave 1 五条泳道物理写目录互斥，无迁移号/`sqlc`/`router.go`/`SpaceApp.tsx` 撞车，且先清掉生产隐性隐患（`logrotate`/`acme.sh`/代理信任链/EXIF）再扩 M3。
  - **Cons**：M3 新功能相对顺延 1 个波次。
- **Option B2（弃用）：Wave 1 将 A 与 M3 同波次并行**
  - **Pros**：M3 最早开工。
  - **Cons**：必须先合并串行骨架 PR 并高频处理 `sqlc`/`router.go`/`SpaceApp.tsx` 冲突，拉低蜂群并行度。

### 维度 C：只读运维 MCP 运行形态（细化 ADR-0002 维度 F）
- **Option C1（选定）：Go 静态单文件 `server/cmd/harbor-mcp` + 纯标准库 JSON-RPC 2.0 `stdio`（经 SSH 按需拉起）+ PostgreSQL `harbor_ro`**
  - **Pros**：VPS1 **零常驻内存、零新增端口**；复用仓库已有 `go.mod` 中的 `pgx/v5`，**不新增任何第三方 Go 依赖**，与 Lane 2 零 `go.mod` 冲突。
  - **Cons**：不支持无 SSH 能力的外部云端客户端，且手工维护轻量 JSON-RPC 2.0 `stdio` 分发器需自行覆盖协议单测。
- **Option C2（弃用）：常驻 `127.0.0.1` HTTP MCP 容器，或 Python `uv`/FastMCP 运行时**
  - **Pros**：前者支持长连接复用，后者 SDK 生态现成。
  - **Cons**：前者在 2C4G 增加常驻内存；后者需在 VPS1 额外维护 Python 虚拟环境与依赖升级面。

## 4. Decision Outcome

选定 **Option A1 + B1 + C1**，同时锁定 Wave 1 范围克制原则（遵循 YAGNI）：
- 不在 Wave 1 新增自助改密接口（改为 `seed-user` CLI 同步吊销旧 Redis 会话）或替换图片接口（留待 Wave 2 M3 多图相册统一演进）；
- Lane 4（`deploy/k8s/`）演练沿用现有 `LocalStore` + 单节点本地 PVC，不提前引入外部对象存储（R2/OSS）。

### Durable Security Waiver（对安全审计 #1 的持久豁免）
- **Waives**: `docs/reports/2026-12-04-harbor-security-audit.md` #1（跨账号作品写入隔离）与 `docs/specs/2026-12-02-harbor-design.md` §3.3 中「`partner` 仅编辑/删除自己作品」条款。
- **Rationale**: `space.` 为仅 2 名白名单成员（`owner` 与 `partner`）的私人共创工作台，无公众注册入口；共享编辑/删除权是核心业务需求。
- **Non-Waived Invariants**:
  1. 未登录匿名请求对所有 `/api/v1/artworks*` 写接口、`/api/v1/media/:id` 与 `/_private_media/*` 仍强制返回 401/404；
  2. `/api/v1/audit-logs` 仍严格限定 `owner` 角色（`partner` 必返 403）；
  3. 每次共享编辑/删除均由 `audit_logs` 持久化真实 `actor_id` 及原 `owner_id`，前端强制二次确认防止误删；
  4. `SameSite=Strict` + `RequireSameOrigin` + 登录限流 + `X-Accel-Redirect` 物理隔离保持不变。

## 5. Consequences and Trade-offs

- **Positive**：
  - Wave 1 五条泳道物理文件零重叠，可直接并行执行并通过独立 CI 门禁验收入库；
  - 2 人共创工作台消除 404 断层并补齐误删保护、展墙排序与 JPEG EXIF 自动旋转；
  - 本机 Gemini CLI 通过 SSH `stdio` 按需拉起 `harbor-mcp`，在 2C4G 零常驻成本下获得只读巡检能力。
- **Negative（及缓解措施）**：
  - **共创权限扩大单账号泄露半径**：一旦 `partner` 凭据泄露，可修改或删除 `owner` 上传的作品。缓解措施：白名单强口令 + `seed-user` 改密即刻全端踢会话 + Redis/Nginx 双层登录限流 + 每日备份与月度隔离恢复演练 + 审计账本完整记录 `actor_id`。
  - **自研极简 MCP `stdio` 分发器需紧跟规范**：仅实现 5 个只读工具与 `initialize`/`tools/list`/`tools/call`/`ping`，通过协议级单元测试锁死 JSON-RPC 2.0 换行分帧与 `stderr`-only 日志规则。
- **Compliance Guardrail**：
  - Go API 集成测试（跑在 CI 真实 PG 16 + Redis 7 上）断言：匿名写作品必返 401、`partner` 与 `owner` 可共享编辑/删除且审计日志写入真实 `actor_id`、`partner` 访问 `/api/v1/audit-logs` 必返 403；
  - `server/internal/mcp` 集成测试断言：`harbor_ro` 对 `artworks` 执行 `INSERT`/`UPDATE`/`DELETE` 以及 `SELECT password_hash FROM users` 均被 PostgreSQL 物理拒绝；
  - `scripts/verify_k8s_manifests.py` 纳入 CI，强制校验 `deploy/k8s/` 零凭据、非 root `securityContext`、探针、资源限额与 `NetworkPolicy`。
