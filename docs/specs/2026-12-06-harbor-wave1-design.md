# Design Specification: Harbor Wave 1 安全/代码/工作室收口、k8s 演练与只读 MCP（五泳道并行）

**Date**: 2026-12-06 | **Status**: APPROVED | **Target Path**: `docs/specs/2026-12-06-harbor-wave1-design.md`  
**Companion ADR**: [`docs/adr/0003-harbor-wave1-co-creation-and-platform.md`](../adr/0003-harbor-wave1-co-creation-and-platform.md)  
**Upstream Baseline**: [`docs/adr/0002-harbor-post-m2-evolution.md`](../adr/0002-harbor-post-m2-evolution.md)、[`docs/reports/2026-12-04-harbor-security-audit.md`](../reports/2026-12-04-harbor-security-audit.md)、[`docs/reports/2026-12-04-p2-hardening-incident-review.md`](../reports/2026-12-04-p2-hardening-incident-review.md)

---

## 1. Problem Statement & User Value

- **Why build this**:
  1. **消除生产隐性断服炸弹**：P2 非 root `nginx`(101) 上线后，`deploy/logrotate/harbor-nginx` 缺少 `su 101 101` 将导致日志跳过轮转打满磁盘，`deploy/acme/README.md` 续签钩子未维持 `privkey.pem` `640 root:101` 且用 `|| true` 静默吞错；同时 Docker `host`→`bridge` 代理信任链错配导致非登录接口的审计 `ip_hash` 失真，`/api/v1/media/` 缺少独立限流桶。
  2. **修复共创工作室真实体验断层**：P1 IDOR 修复使 `owner`/`partner` 互相点击编辑/删除时出现 404；点击「删除」无二次确认易误删真图；无法在前端编辑 `sort_order`/`year` 决定 `art.` 首屏展墙顺序；伴侣手机竖拍 JPEG 因缺少 EXIF 方向旋转会横置。
  3. **并行交付高杠杆平台能力**：在不干扰上述收口文件边界的前提下，同步落地 M4 云原生 `deploy/k8s/` 演练清单（强化求职工程背书）与 ADR-0002 维度 F 的零常驻只读运维 MCP（强化日常巡检）。
- **Target Scenarios & Personas**:
  - **伴侣 & 仓库主人（`space.`）**：共同策展 `art.`，安全删除（带确认）、自由调整展墙排序与年份、上传竖拍手机照片不倒图。
  - **仓库主人（运维 / 面试展示）**：消除定时续签与日志轮转隐患；在 CI 内通过真实 PG/Redis 与完整 Nginx 模板 smoke 拦截回归；在本地 `kind`/VPS2 演练 k8s；通过本机 Gemini CLI + SSH `stdio` 只读巡检 VPS1。
- **Cost of Doing Nothing**:
  - 约 60 天内自动续签或长期日志增长可能引发静默断服；伴侣日常传图会持续遭遇倒图、无法排序、误删无提示与共创 404；CI 仍无法拦截真实 SQL 与 Nginx 模板渲染故障。

---

## 2. User Journey & Core Flow

### 2.1 伴侣/主人共创策展闭环（`space.`，`<= 3` 步）
1. **Trigger**：登录 `space.` 打开右侧作品印张库抽屉。
2. **Interaction**：任意白名单成员可编辑任意作品的标题/分类/标签/说明/**年份/展墙排序权重**，或切换公开/私密；点击「删除」时弹出 0px 确认对话框（展示作品标题与不可恢复提示）。
3. **Outcome**：确认后执行删除并刷新列表；调整排序权重后 `art.` 首屏 3 面混凝土展墙按 `sort_order DESC, created_at DESC` 即时生效；审计账本翻页可见完整 `actor_id` 与操作 `detail`。

### 2.2 本机只读运维巡检闭环（`harbor-mcp`，`<= 2` 步）
1. **Trigger**：本机 Gemini CLI 通过 SSH 启动远程单文件 `harbor-mcp`（`stdio` 传输，用完即退出）。
2. **Interaction**：调用参数化只读工具查询健康状态、作品统计、脱敏审计日志、备份新鲜度或脱敏 Nginx 错误日志摘要。
3. **Outcome**：任何越权写入或访问 `users.password_hash` 的企图均被 PostgreSQL `harbor_ro` 角色在数据库层物理拒绝。

### 2.3 Friction Points & Recovery
- **登录防锁号与防爆破平衡**：保持每 IP+用户名 `5次/15m` 与 Nginx `12r/m`，将全局同用户名限流调优为 `25次/15m`，降低外部探测者锁死真实用户的概率；`429` 仍返回准确 `Retry-After` 倒计时。
- **JPEG 竖拍图片上传**：上传含 EXIF Orientation `2–8` 的 JPEG 时后端自动纠正像素方向再转码 WebP，前端无需用户手动旋转。
- **删除防误触**：删除按钮打开确认弹窗，默认焦点在「取消」或明确区分确认动作，误点可一键退出。

---

## 3. Architecture, Swimlane Contracts & Data Models

### 3.1 五泳道零冲突物理写边界（Wave 1 Swarm 拓扑）

| 泳道 | 归属 | 独占写入路径（严禁跨界修改） | 消费的共享契约（本规格锁定） |
| :--- | :--- | :--- | :--- |
| **Lane 1：边缘/运维/CI** | A | `deploy/nginx/*`、`deploy/compose/*`、`deploy/logrotate/*`、`deploy/acme/*`、`scripts/restore_harbor.sh`、`scripts/smoke_web_image.py`、`scripts/smoke_api_image.py`、`scripts/verify_host_prereqs.py`、`scripts/verify_m1_edge.py`、`scripts/verify_m2_stack.py`、`.github/workflows/ci.yml` | `HARBOR_TRUSTED_PROXIES=127.0.0.1,::1,172.16.0.0/12`；`harbor-api` UID/GID=`100:101` |
| **Lane 2：Go 后端核心** | A | `server/cmd/harbor-api/**`、`server/internal/{api,auth,config,db,httperr,media,migrate}/**`、`server/sql/queries/**` | 下文 §3.2 JSON/SQL 契约；零新增 `go.mod` 依赖 |
| **Lane 3：`space.` 工作室与前端** | A | `web/**` | 下文 §3.2 JSON 契约（`author_id`、分页、`sort_order`/`year`） |
| **Lane 4：M4 k8s 演练** | C1 | `deploy/k8s/**`、`scripts/verify_k8s_manifests.py`、`docs/runbooks/2026-12-06-k8s-drill-runbook.md` | 复用既有容器镜像接口（`80`/`443`/`8081`/`8080`、`/healthz`、`/readyz`、`.env.example` 键名） |
| **Lane 5：只读运维 MCP** | B | `deploy/postgres/init-harbor-ro.sql`、`server/cmd/harbor-mcp/**`、`server/internal/mcp/**`、`docs/runbooks/2026-12-06-mcp-ops-runbook.md` | 零新增 `go.mod` 依赖（纯 Go stdlib JSON-RPC 2.0 + 既有 `pgx/v5`）；只读现有表结构与 `latest-status.json` 契约 |

> **合并约束**：`.github/workflows/ci.yml` 与 `docs/README.md` 索引更新分别归 Lane 1 与最终整合步骤处理，避免多线程编辑同一根文件。

### 3.2 跨泳道接口契约（Lane 2 ↔ Lane 3 锁定）

1. **作品响应体（向后兼容增量）**：
   - `GET /api/v1/public/artworks`：**保持不返回 `author_id`**（避免对匿名访客暴露内部用户 UUID）。
   - `GET /api/v1/artworks`、`POST /api/v1/artworks`、`PATCH /api/v1/artworks/:id`：在 `artworkResponse` 新增 `author_id: string`（UUID，带 `json:"author_id,omitempty"`，仅鉴权接口填充）。
   - `GET /api/v1/public/artworks` 与 `GET /api/v1/artworks` 支持可选分页参数 `limit`（`1..500`，缺省保持返回全量以兼容现有调用）与 `offset`（`>= 0`）。
2. **输入上限与错误码（`400 Bad Request` / `413 Payload Too Large`）**：
   - JSON 请求体：`POST /api/v1/auth/login` 上限 `64 KiB`；`PATCH /api/v1/artworks/:id` 上限 `1 MiB`（超限返回 `413`）。
   - 密码长度：`req.Password` 上限 `256` 字节（超限返回 `400 invalid_credentials_length`）。
   - 作品文本字段：`title` `1..200` 字符、`description` `<= 4000` 字符、`category` `<= 64` 字符、`tags` 最多 `20` 项且单项 `<= 48` 字符。
3. **共创写权限契约（ADR-0003 豁免生效）**：
   - `PATCH /api/v1/artworks/:id` 与 `DELETE /api/v1/artworks/:id` 校验 `RequireAuth`（白名单 `owner`/`partner`），取消 `existing.AuthorID != sess.UserID` 限制与 SQL `AND author_id = ...`；
   - 审计日志 `artwork.update` / `artwork.delete` 记录 `actor_id = sess.UserID`，并在 `detail_json` 中附加 `"author_id": existing.AuthorID.String()`。
4. **审计日志接口（无后端破坏性改动）**：
   - 复用现有 `GET /api/v1/audit-logs?limit=50&offset=0`，前端 `AuditLogPanel` 消费 `total`/`limit`/`offset` 实现翻页与单行 `detail` 展开。

### 3.3 各泳道核心技术设计

#### Lane 1（边缘、容器与 CI）
- **`logrotate` & `acme.sh`**：`deploy/logrotate/harbor-nginx` 显式加 `su 101 101` 与 `create 0640 101 101`；`deploy/acme/README.md` 修正 `install -d -m 700 /root/.acme.sh` 并将 `--reloadcmd` 改为先 `chown root:101` + `chmod 640 privkey.pem` + `chmod 644 fullchain.pem` 再执行 `docker exec harbor-web nginx -s reload`（移除静默吞错 `|| true`）。
- **Nginx SSOT 与边缘防护**：
  - 抽出 `deploy/nginx/security-headers.conf` 公共片段，各 `location` 统一 `include /etc/nginx/snippets/security-headers.conf;`（统一 `X-Frame-Options: DENY` 对齐 CSP `frame-ancestors 'none'`，消除 15 处手工复制与 `art.` 漂移）；
  - 在 `http.conf.template` 监听 `${HARBOR_HTTPS_INTERNAL_PORT}` 增加 `default_server` 块（`return 444;`），拦截任意未知子域；
  - 新增 `limit_req_zone $binary_remote_addr zone=harbor_media:10m rate=60r/s;` 并挂到 `location /api/v1/media/`（`burst=120 nodelay`）；
  - 为 SPA HTML 入口增加 `Cache-Control: no-cache`，为 `location /plates/` 增加 `expires 7d; Cache-Control: public, max-age=604800`；
  - 删除 `deploy/nginx/nginx.conf` 首行冗余 `user nginx;`。
- **Compose 与镜像固定**：
  - `Dockerfile.api` 固定 `addgroup -S -g 101 harbor && adduser -S -u 100 -G harbor harbor`；
  - `docker-compose.yml` 删除 `harbor-web` 无效的 `cap_add: NET_BIND_SERVICE`；`harbor-redis` 改为容器启动时 `umask 077` 写入 `/tmp/redis.conf` 再 `exec redis-server /tmp/redis.conf --appendonly yes`（避免密码暴露在 `ps` 参数中）；为 `harbor-postgres`（`0.75`）与 `harbor-redis`（`0.50`）补齐 `cpus` 限额；`HARBOR_TRUSTED_PROXIES` 默认扩展为 `127.0.0.1,::1,172.16.0.0/12`。
- **备份与门禁补盲**：
  - `scripts/restore_harbor.sh` 增加 `tar -tvzf` 预检，拒绝任何符号链接/硬链接条目（行首 `l`/`h`）；
  - `scripts/smoke_web_image.py` 扩展为在非 root `nginx` 容器内挂载渲染真实 `nginx.conf` + 模板 + 临时自签证书并执行 `nginx -t`；
  - 新增 `scripts/smoke_api_image.py` 验证 `Dockerfile.api` 以 `uid=100/gid=101` 运行且媒体目录可写；
  - `scripts/verify_host_prereqs.py` 补检 `opt/harbor/certs/db/server.crt`（`POSTGRES` 可读）与存在时的 `.env` 权限 `<= 0600`；
  - `.github/workflows/ci.yml` 新增 PostgreSQL 16 + Redis 7 service container 运行真实集成测试、接入 `smoke_api_image.py` 与依赖漏洞检查。

#### Lane 2（Go 后端核心）
- **统一可信客户端 IP 提取**：新建 `clientIP(c, trustedProxies)`，**仅当 `c.RemoteIP()` 命中 `trustedProxies` 时**读取 `X-Real-IP` / `X-Forwarded-For`，否则直接返回 `c.RemoteIP()`；所有登录、登出、作品审计统一调用该函数。
- **鉴权与配置加固**：`config.LoadFromEnv` 拒绝空值或占位符 `HARBOR_REDIS_PASSWORD`；登录失败路径对不存在/禁用用户执行一次恒时 dummy Argon2id 校验；`UsernameLoginMaxAttempts` 调整为 `25`；`session.Revoke` 同步对 `harbor:user_sess:<uid>` 执行 `SRem`；`seed-user` 在配置了 `HARBOR_REDIS_ADDR` 时同步调用 `RevokeAllForUser` 踢掉旧会话；`meHandler` 统一走 `httperr.WriteError`。
- **媒体管线修复**：`Processor.Process` 改为**先抢占 `p.sem` 信号量再 `io.ReadAll`** 控制并发内存峰值；新增纯标准库 JPEG APP1 EXIF Orientation（Tag `0x0112`，值 `1..8`）解析与像素旋转/翻转函数，保证竖拍照片转 WebP 后方向正确。
- **可观测性、连接池与迁移锁**：
  - `httperr.RequestIDMiddleware` 仅保留匹配 `^[A-Za-z0-9._-]{1,128}$` 的入站 ID，否则生成新 UUID；
  - 新增结构化 JSON HTTP 访问日志中间件（记录 `request_id`、`method`、`path`、`status`、`latency_ms`、`ip_hash`）；
  - `pgxpool` 显式配置 `MaxConnLifetime=30m`、`MaxConnIdleTime=5m`、`HealthCheckPeriod=1m`；`redis.Options` 显式配置 `DialTimeout=3s`、`ReadTimeout=3s`、`WriteTimeout=3s`；
  - `migrate.applyMigrations` 使用 PostgreSQL 事务级建议锁 `SELECT pg_advisory_xact_lock(742819304112)` 保护表创建与单步迁移，消除多副本启动 DDL 竞态。

#### Lane 3（`space.` 工作室与前端）
- **`ArtworkEditorCard.tsx` & `PublishArtworkForm.tsx`**：增加 0px Radix `<Dialog>` 删除二次确认弹窗；编辑态补齐 `year` 与 `sort_order` 输入框（发布抽屉可选填 `sort_order`）；按共享共创契约对登录态开放操作按钮。
- **`AuditLogPanel.tsx`**：接入 `offset` 状态实现上一页/下一页分页，支持展开单条 `detail` JSON 与截断展示 `ip_hash`。
- **遗留黄牌修复**：`ProjectModal.tsx` 缓存最近非空 `project` 使 Radix 关闭动画完整播放；`TransitionContext.tsx` 将 `/cv` 判定收敛为 `pathname === '/cv' || pathname.startsWith('/cv/')`；`geometry.ts` 支持 `import.meta.env.VITE_HARBOR_DOMAIN` 构建期覆盖（默认 `xn--my-qc1d4t.world`）。

#### Lane 4（M4 `deploy/k8s/` 演练清单）
- 目录结构：`deploy/k8s/base/`（Namespace、Deployments、Services、PVCs、Ingress、NetworkPolicy、HPA、ConfigMap/Secret 占位模板）+ `deploy/k8s/overlays/kind/` + `deploy/k8s/overlays/vps2/`。
- 安全与高可用基线：`harbor-web`（`uid 101`）与 `harbor-api`（`uid 100, gid 101`，`replicas: 2`，`RollingUpdate maxUnavailable: 0`）均设 `runAsNonRoot: true`、`allowPrivilegeEscalation: false`、`capabilities.drop: [ALL]`、Liveness/Readiness 探针、CPU/内存 `requests`/`limits`、HPA（2–4 副本）与命名空间默认拒绝入站 `NetworkPolicy`。
- 静态校验：`scripts/verify_k8s_manifests.py` 校验零真凭据/公网 IP、非 root 安全上下文、探针、资源限额与 `NetworkPolicy`，并附演练手册 `docs/runbooks/2026-12-06-k8s-drill-runbook.md`。

#### Lane 5（只读运维 MCP Server）
- **PostgreSQL 物理只读层**（`deploy/postgres/init-harbor-ro.sql`）：幂等创建 `harbor_ro` 角色（`NOSUPERUSER NOCREATEDB NOCREATEROLE`、`default_transaction_read_only = on`、`statement_timeout = '3s'`），创建脱敏视图 `harbor_ro_users (id, username, role, is_active, created_at)`，仅授予 `artworks`、`media_assets`、`audit_logs` 与 `harbor_ro_users` 的 `SELECT`，显式 `REVOKE ALL ON TABLE users FROM harbor_ro`。
- **纯标准库 MCP `stdio` 服务**（`server/cmd/harbor-mcp` + `server/internal/mcp`）：
  - 实现 MCP `stdio`（JSON-RPC 2.0 换行分帧、`protocolVersion: "2025-03-26"`），所有日志仅写 `stderr`，`stdout` 仅输出合法 JSON-RPC 消息；
  - 实现 `initialize`、`notifications/initialized`、`ping`、`tools/list`、`tools/call`；
  - 仅暴露 5 个封闭参数只读工具（禁止任意 SQL、禁止 Shell、禁止读 `.env`/私钥/私密媒体原文件）：
    1. `harbor_health_summary`（PG `SELECT 1` + 本机 `127.0.0.1` `/healthz`/`/readyz` 探测）
    2. `harbor_artwork_stats`（按可见性与分类统计作品数、媒体总大小）
    3. `harbor_recent_audit_logs`（`limit` `1..100`、可选 `action` 枚举过滤，返回脱敏审计记录）
    4. `harbor_backup_status`（读取 `latest-status.json` 并按 `<= 26h` 与 `SHA256SUMS` 规则判定新鲜度）
    5. `harbor_service_log_summary`（读取白名单路径下 Nginx 错误日志尾部最多 200 行并脱敏 IP/Cookie/Authorization）。

---

## 4. Edge Cases, Resilience & Four Known Defect Classes Pre-Check

1. **Error-classification width（错误分类宽度）**：
   - `harbor-api` 严格区分 `400/401/403/404/413/415/429`（Permanent）与 `503`（Retryable，仅 DB/Redis 瞬断或超时）及 `500`（Internal）；新增的字段超长/密码超长归 `400`，JSON 体超限归 `413`，绝不笼统吞成 `503`；
   - `harbor-mcp` 区分工具参数非法/未注册工具（JSON-RPC `-32602` / `isError: true` Permanent）与 PG `statement_timeout`/连接失败（Retryable 并在 `stderr` 记录底层根因）；
   - `acme.sh` 续签命令移除 `|| true`，任何权限修复或 `nginx -s reload` 失败必须非零退出并由 cron 告警。
2. **Cancelled-context teardown（取消上下文收尾写入）**：
   - `harbor-api` 的 `RecordAudit`、事务回滚与媒体失败清理均保持 `context.WithoutCancel(ctx)` + `5s` 超时；
   - `harbor-mcp` 收到 `EOF`/`SIGINT`/`SIGTERM` 取消根上下文时，使用独立 `3s` detached timeout 关闭 `pgxpool` 连接，防止悬挂后端会话。
3. **Progress semantics（绝对状态进度语义）**：
   - `harbor_backup_status` 与 `verify_backup_freshness.py` 共享绝对 UTC 时间戳 `last_verified_backup_utc` 语义；
   - `AuditLogPanel` 分页与 `harbor_artwork_stats` 均直接反映 PostgreSQL 持久化绝对计数，重启/重入结果恒一致。
4. **One rule, two implementations（同一规则单一事实源）**：
   - Nginx 安全头抽出单一 `security-headers.conf` 片段统一 `include`，消除 15 处手写漂移；
   - Go 后端所有请求入口统一复用 `clientIP(c, trustedProxies)`，消除 `loginClientIP` 与 `c.ClientIP()` 双实现漂移；
   - `Dockerfile.api` 显式固定 UID/GID `100:101`，与 `verify_host_prereqs.py` 单点对齐；
   - MCP 只读边界由 PostgreSQL `harbor_ro` 权限物理强制，不依赖 Prompt 声明。

---

## 5. Test Strategy & Verification Commands

- **仓库与契约门禁（Lane 1 & Lane 4）**：
  - `python3 scripts/check_repo_hygiene.py --all`
  - `python3 scripts/check_repo_structure.py --all`
  - `python3 scripts/verify_m1_edge.py && python3 scripts/verify_m2_stack.py`
  - `python3 scripts/verify_backup_freshness.py --self-test && python3 scripts/verify_host_prereqs.py --self-test`
  - `python3 scripts/verify_k8s_manifests.py`
  - `python3 scripts/smoke_web_image.py && python3 scripts/smoke_api_image.py`
- **Go 单元与真实集成测试（Lane 2 & Lane 5）**：
  - `go -C server test -race ./... && go -C server vet ./...`
  - CI 内启动 PostgreSQL 16 + Redis 7 service container，运行 `TestIntegration_RealPostgresAndRedis`（含并发 `ApplyUp` 锁、共创共享写、审计 `actor_id`、`partner` 403）及 `TestMCP_HarborROReadOnlyEnforcement`（验证 `harbor_ro` 写表与读 `users.password_hash` 必遭 PG 拒绝）。
- **前端测试与构建（Lane 3）**：
  - `npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build`

---

## 6. Fog of War & Out of Scope

### Fog of War（留待实机确认，不阻塞 Wave 1 合入）
- **VPS1 容器内 IPv6 可用性**：需在 VPS1 实机确认 `network_mode: host` 下绑定 `[::]:443` 不会因宿主内核配置报错后再决定是否追加 IPv6 监听。
- **VPS1 生产态人工核查项**：外部 HTTP 拨测面板（UptimeRobot/Better Stack）、`HARBOR_RCLONE_REMOTE` 异地备份目标、`pg_hba.conf` `hostssl` 配置、清理历史 `.env.bak.*` 与 `harbor-web-legacy-20261204`、iOS 真机 Safari WebKit 动效点验。

### Explicit Non-Goals（Wave 1 明确不做）
- 不修改任何 CV 简历、个人资料或作品集文案内容（留待用户从外部工作区填充）。
- 不在 Wave 1 实现自助改密 API（仅增强 `seed-user` CLI 同步吊销会话）或单作品替换图片接口（留待 Wave 2 M3 多图相册统一设计）。
- 不在 Wave 1 实施 M3 私密空间新业务表（帖子/相册/留言/SSE）或 M4 旅行青蛙游戏。
- 不在 Wave 1 接入外部云对象存储（R2/OSS）或添加任何远程 SSH 自动部署流水线。

---

## 7. External Technical Evidence (Verified 2026-12-06)

| 技术点 | 来源等级 | 官方定位（Locator） | 确认事实 |
| :--- | :--- | :--- | :--- |
| MCP `stdio` 传输与 JSON-RPC 2.0 规范 | Tier A | `https://modelcontextprotocol.io/specification/2025-03-26/basic/transports` | MCP `stdio`（2025-03-26）使用 UTF-8 换行分隔 JSON-RPC 2.0 消息；服务端不得向 `stdout` 输出非 MCP 文本，所有日志写入 `stderr`。 |
| PostgreSQL 事务级建议锁 | Tier A | `https://www.postgresql.org/docs/16/explicit-locking.html` | PostgreSQL 16 `pg_advisory_xact_lock(bigint)` 在当前事务提交或回滚时自动释放，避免会话锁泄漏，适合串行化并发迁移检查与 DDL。 |

---

## Self-Review Checklist
- [x] Zero `TODO` / `TBD` placeholders
- [x] Ladder of Reuse verified（零新增 Go/Node 第三方依赖；纯 stdlib 实现 JPEG EXIF 旋转与 MCP `stdio` 分发器；k8s 复用现有容器镜像与本地 PVC）
- [x] Four Known Defect Classes explicitly addressed in §4
- [x] Durable waiver for Security Audit #1 recorded in ADR-0003 and aligned with §3.2
- [x] Five Wave 1 swarm lanes have strictly disjoint file write boundaries
