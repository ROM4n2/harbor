# Design Specification: Harbor 个人多用途站点平台

**Date**: 2026-12-02 | **Status**: APPROVED | **Target Path**: `docs/specs/2026-12-02-harbor-design.md`  
**Upstream Requirements**: [`docs/specs/2026-12-02-harbor-requirements.md`](2026-12-02-harbor-requirements.md)  
**Companion ADR**: [`docs/adr/0001-harbor-architecture.md`](../adr/0001-harbor-architecture.md)

---

## 1. Problem Statement & User Value

- **Why build this（「一鱼多吃」）**：
  1. **U1 求职门面**：用户正处于计算机岗位投递期（方向含 Agent 全栈 / 软件开发 / 安卓 / 云防），需要一个面试官打开 3 秒内即可浏览项目经历、架构细节与简历摘要的专业在线入口。
  2. **U2 伴侣共同经营**：伴侣为设计背景、无计算机背景，需要一套独立观感的公开作品集用于求职/求学/接单，以及仅两人可见的私密草稿区与原创小游戏（类旅行青蛙）共创空间。
  3. **U3 工程练习场**：通过真实上线与持续演进，系统性练习 **Nginx（四层 SNI 分流 + 七层反代 + `X-Accel-Redirect`）、PostgreSQL（原生 SQL + 索引/事务）、Redis（安全限流 + 会话状态）、Docker Compose、k8s** 完整工程链路。
- **Target Scenarios & Personas**：
  - **面试官 / 技术主管**：点击主域链接快速审阅项目亮点、架构复盘与在线工程证明（低延迟、标准 443 HTTPS、零无关私密内容干扰）。
  - **伴侣（设计师，非技术用户）**：无需接触 Git/Markdown/命令行，登录后 3 步完成上传与公开/私密分区发布；对外投递时直接分享独立设计子域。
  - **仓库主人（工程师）**：单人可控的运维复杂度，既保证求职期线上服务不断服，又能以同一套业务镜像演练云原生 k8s。
- **Cost of Doing Nothing**：
  - 仅有静态 PDF 简历缺少可交互工程背书；若把三条诉求堆进单一界面会互相稀释专业信号；若在单机 2C4G 上盲目强上 k8s 或跳过分期直接做全栈，会拖慢求职期上线窗口并放大线上故障风险。

---

## 2. User Journey & Core Flow

### 2.1 面试官浏览求职门面（M1 起生效，`<= 3` 步）
1. **Trigger**：访问主域 `https://xn--my-qc1d4t.world`（展示为 `my小宇.world`）。
2. **Interaction**：首屏直达个人定位与核心项目卡片 -> 点击进入任一项目架构复盘或在线简历视图。
3. **Outcome**：在 3 次点击内获取项目背景、技术难点、量化成果与仓库/演示入口；无任何情侣私密区或游戏入口干扰。

### 2.2 伴侣发布/管理设计作品（M2 起生效，`<= 3` 步）
1. **Trigger**：打开 `https://space.xn--my-qc1d4t.world`，使用白名单单用户凭据登录（不开放注册）。
2. **Interaction**：拖拽上传设计图片（后端自动转 WebP + 生成缩略图）并填写标题/说明 -> 选择可见性：**「公开到 `art.`」** 或 **「仅两人私密可见」**。
3. **Outcome**：点击发布即刻生效——公开作品实时出现在 `https://art.xn--my-qc1d4t.world`，私密草稿仅登录态可见，且图片物理隔离在受鉴权目录。

### 2.3 伴侣对外展示与两人游戏互动（M1 占位 -> M2 动态 -> M4 游戏）
1. **公开展示**：导师/甲方访问 `https://art.xn--my-qc1d4t.world` 直接看到独立风格化设计作品集。
2. **两人共创游戏（M4）**：登录 `https://space.xn--my-qc1d4t.world/game` 进入旅行青蛙式养成页面（可选开放只读游客试玩路由用于面试展示）。

### 2.4 Friction Points & Recovery
- **中文 IDN 域名在招聘系统转码**：`my小宇.world` 在部分系统会显示为 `xn--my-qc1d4t.world`；架构保持域名配置化（Nginx + 环境变量），后续若补充纯英文短域名可直接并行绑定，零代码改动。
- **伴侣上传大图超时或格式不对**：前端上传前校验文件大小与扩展名并展示清晰中文提示（如“单张图片上限 20MB，支持 PNG/JPG/WebP”）；后端按 Magic Bytes 二次校验，失败返回明确原因并支持单张重试。
- **登录失败 / 触发防爆破**：连续输错密码触发 Redis 滑动窗口限流时，返回明确倒计时提示（`Retry-After`），不锁死数据库。

---

## 3. Architecture & Data Models

### 3.1 总体拓扑（VPS1 2C4G 生产 + 本地/VPS2 k8s 演练）

```text
Internet :443 (TLS)
   │
   ▼
[VPS1 宿主机 / 入口容器: Nginx stream (ssl_preread on)]
   ├── SNI = 代理伪装域名 ──────────────► 127.0.0.1:<anytls_port> (现有 anytls 代理，零改动协议)
   └── SNI = *.xn--my-qc1d4t.world / 根域 ─► 127.0.0.1:<https_internal_port> (Nginx HTTP/HTTPS)
                                              ├── Host: 根域      -> 静态前端 (求职门面)
                                              ├── Host: art.*     -> 静态前端 (公开作品集) + 公开 WebP 媒体 (Referer 防盗链)
                                              └── Host: space.*   -> 静态前端 (私密工作台 & M4 游戏)
                                                                     ├── /api/*            -> Go (Gin) API 容器
                                                                     └── /_private_media/* -> internal; 仅由 Go 返回 X-Accel-Redirect 触发

[Docker Compose 内网 (harbor-net, 仅内部可达)]
   ├── api (Go + Gin + pgx/v5 + sqlc + go-redis)
   ├── postgres (PostgreSQL, 本地命名卷持久化)
   └── redis (Redis, 仅内网监听 + 密码/ACL, 承载限流/会话/游戏状态)
```

### 3.2 技术栈选型与职责边界

| 层级 | 选型 | 职责与选型理由 |
|---|---|---|
| 边缘入口 | Nginx (`stream` + `http`) | 443 SNI 四层分流共存 `anytls`；泛域名 TLS 终止；静态资源直出；公开图防盗链与限流；私密图 `X-Accel-Redirect` 内部零拷贝转发 |
| 前端 | React + TypeScript + Vite + Tailwind CSS | M1 构建纯静态产物由 Nginx 直出（零 Node 常驻内存）；一套技术栈覆盖 M1 门面、M2 上传工作台与 M4 游戏交互；Tailwind 便于设计师迭代风格 |
| 后端 | Go + Gin + `pgx/v5` + `sqlc` + `go-redis` | 高性能低内存；以原生 PostgreSQL SQL + `sqlc` 编译期生成类型安全访问层替代重型 ORM，直接深度练习 SQL |
| 关系数据库 | PostgreSQL | 白名单账号、审计日志、作品元数据与分区（`public`/`private`）、草稿记录、M4 游戏存档与事件日志 |
| 内存状态层 | Redis | **拒绝伪缓存**，仅承担真实职责：登录防爆破限流、Session/Refresh Token 吊销黑名单、接口限流、M4 游戏定时事件队列/状态 |
| 媒体存储 | VPS1 本地持久化卷 + `MediaStore` 接口 | Go 上传管线自动转 WebP + 生成缩略图 + 可选淡水印；公开目录与私密目录物理分离；代码层抽象 `MediaStore` 便于日后无缝迁 R2/OSS |
| 生产编排 | Docker Compose（VPS1） | 单机 2C4G 稳定省内存，出故障可分钟级回滚，保障求职站高可用 |
| 云原生演练 | Kubernetes（本地 `kind` + 按需开机 VPS2） | 复用同一套容器镜像编写 Kustomize/Helm 清单，演练探针、滚动发布、Ingress、NetworkPolicy、HPA/资源限额，不拿 VPS1 线上求职站冒险 |

### 3.3 认证与权限模型（M2）

- **用户模型**：关闭公开注册接口；通过初始化脚本或环境变量注入白名单账号（`owner` 管理员 + `partner` 伴侣账号），密码使用 `argon2id` 哈希存储。
- **会话机制**：`HttpOnly + Secure + SameSite=Lax` Cookie 承载短期 Access Token / Session ID，状态与吊销列表记录在 Redis，支持主动登出与强制全端下线。
- **权限矩阵**：
  - `anonymous`：可读主域求职内容、可读 `art.` 公开作品列表及公开 WebP 媒体；禁止访问 `space.` 写接口及任何 `private` 媒体。
  - `partner`：可读写 `space.` 草稿、上传/编辑/删除自己的作品、切换作品 `public`/`private` 可见性、游玩 M4 游戏。
  - `owner`：拥有 `partner` 全部权限 + 审计日志查看 + 系统配置/备份触发。

### 3.4 核心数据模型草案（PostgreSQL，M2 落地）

- `users (id, username, role, password_hash, is_active, created_at)` — 严格白名单，无自助注册入口。
- `artworks (id, author_id, title, description, visibility, tags, cover_object_key, sort_order, created_at, updated_at)` — `visibility IN ('public', 'private')`，索引 `(visibility, sort_order DESC, created_at DESC)`。
- `media_assets (id, artwork_id, object_key, thumb_key, mime_type, size_bytes, width, height, sha256, visibility, created_at)` — 记录原图/WebP/缩略图路径与哈希，单点约束可见性。
- `audit_logs (id, actor_id, action, target_type, target_id, ip_hash, result, detail_json, created_at)` — 记录登录、上传、可见性变更与删除操作。
- `game_states` & `game_events`（M4 增量迁移表）— 记录旅行青蛙状态机当前态、出发/预计归来时间戳、明信片与道具清单。

### 3.5 Monorepo 仓库目录规划（经审批后在 M1 计划中落地）

> 注：本仓库现阶段仍仅包含文档与门禁脚本；待本规格书审批通过进入 `dfs-plan` 后，再同步更新 [`AGENTS.md`](../../AGENTS.md) 与 [`README.md`](../../README.md) 声明 Monorepo 规则，**且始终严守红线：永不提交密码、私钥、TLS 证书文件、Clash 订阅文件或服务器凭据**。

```text
harbor/
├── docs/                 # 文档索引、需求与规格 (specs/)、ADR (adr/)、部署运维 (runbooks/)、审计报告 (reports/)；过时文档进各自 archive/
├── web/                  # React + TS + Vite + Tailwind 前端（按子域入口/路由组织）
├── server/               # Go + Gin + sqlc + pgx 后端（M2 引入）
├── deploy/
│   ├── nginx/            # Nginx stream + http 配置模板（占位变量，无真实密钥）
│   ├── compose/          # Docker Compose 生产编排模板 + .env.example
│   └── k8s/              # M3 Kubernetes / Helm 演练清单
└── scripts/              # 仓库门禁脚本（hygiene / structure）与备份脚本模板
```

### 3.6 四期里程碑与验收标准

| 里程碑 | 目标范围 | 验收标准（用户本人执行部署，仓库提供代码/配置模板与验证清单） |
|---|---|---|
| **M1：求职紧急上线** | Nginx `stream` 443 SNI 分流 + 泛域名 HTTPS + 主域求职门面（静态 React/Vite）+ `art.` 伴侣首版静态占位 + Docker Compose 编排 | 1. 代理通过 443 仍正常连通；<br>2. 手机/公司网络直连 `https://xn--my-qc1d4t.world` 与 `https://art.xn--my-qc1d4t.world` 均绿锁 200；<br>3. 求职门面 3 步内可读核心项目、技术复盘与简历摘要。 |
| **M2：动态后端与伴侣共创** | Go/Gin + PostgreSQL + Redis 上线；白名单登录与防爆破限流；伴侣 3 步上传/转 WebP/分区发布；私密图 `X-Accel-Redirect`；定时备份脚本 | 1. 伴侣独立完成登录->拖图->切换公开/私密；<br>2. 未登录直接请求私密图 URL 或 `/_private_media/*` 必返 401/404；<br>3. 连续错密触发 Redis 429 限流并带 `Retry-After`；<br>4. 备份与单次恢复演练通过。 |
| **M3：云原生 k8s 演练** | 同一镜像输出 `deploy/k8s/` 清单，在本地 `kind` + 按需开机 VPS2 跑通完整编排 | 1. 跑通 Deployment/Service/Ingress、Liveness/Readiness 探针、零停机滚动升级与回滚、NetworkPolicy 隔离；<br>2. 产出结构化架构复盘文档并挂入 M1 求职门面。 |
| **M4：旅行青蛙共创游戏** | `space.` 挂入旅行青蛙式网页养成游戏（Go 状态机 + PG 存档 + Redis 定时/事件 + 伴侣美术资产） | 1. 基于时间戳状态机完成出发/旅行/归来/明信片闭环（重启不丢进度）；<br>2. 可选开放只读游客试玩入口，不影响私密区安全边界。 |

---

## 4. Edge Cases, Resilience & Four Known Defect Classes Pre-Check

### 4.1 传输与资源韧性
- **超时与优雅停机**：Go `http.Server` 显式配置 `ReadHeaderTimeout` / `ReadTimeout` / `WriteTimeout` / `IdleTimeout`，监听 `SIGINT`/`SIGTERM` 执行有界 `srv.Shutdown(ctx)`，避免容器重启截断上传请求。
- **上传体积与内存上限**：2C4G 环境下限制单图上传上限（默认 20MB）与同时解码并发数（如 Go worker semaphore = 2），防止多张超大图同时解码触发 OOM。
- **Redis 短时不可用降级策略**：鉴权/限流路径对 Redis 错误采取 **Fail-Closed（拒绝敏感写操作与登录）** 并记录根因日志，不静默放行无鉴权访问；只读公开页面不依赖 Redis，Redis 故障不影响主域与 `art.` 公开浏览。

### 4.2 Four Known Defect Classes Pre-Check（强制预检）

1. **Error-classification width（错误分类宽度）**
   - **Permanent（不可重试，4xx）**：参数校验失败（400）、凭据错误/会话失效（401）、权限不足/非白名单（403）、资源不存在（404）、文件超限（413）、非法 MIME/Magic Bytes（415）、触发登录限流（429，携带 `Retry-After`）。
   - **Retryable（可重试，5xx）**：PostgreSQL 连接池瞬时耗尽或网络抖动、Redis 短时超时、磁盘 I/O 临时失败（503）。
   - **日志约束**：禁止宽泛 `recover/catch -> 503` 掩盖配置错误或 SQL 语义错误；所有 5xx 必须输出含 `request_id`、`error_class` 与底层 `err` 根因的结构化日志，前端仅展示安全提示文案。
2. **Cancelled-context teardown（取消上下文的收尾写入）**
   - 当客户端中途断开上传（`r.Context()` 已取消）或容器收到 `SIGTERM` 时，任何收尾动作（删除已写入本地磁盘的孤儿临时文件、向 PostgreSQL 写入审计/登出终态、释放连接池）**必须使用 `context.WithoutCancel(ctx)` 配合独立短超时（如 `5s`）**，绝不把已取消的请求上下文直接传给收尾数据库或清理逻辑。
3. **Progress semantics（绝对状态进度语义）**
   - 备份完成度、作品集统计数、以及 M4 旅行青蛙的行程进度（已出发时长、是否归来、已收集明信片数）**一律由持久化绝对状态推导**（PostgreSQL 记录数与 UTC `departed_at`/`return_at` 时间戳），绝不使用内存增量计数器或单次任务 delta，确保服务重启、重复触发或空跑后结果恒准确。
4. **One rule, two implementations（同一规则单一事实源）**
   - **上传大小与格式**：Nginx 仅设置粗粒度安全防线（`client_max_body_size` 略高于业务上限以挡恶意巨包），Go 后端作为唯一业务校验真相源（精确字节上限 + Magic Bytes 校验），并在 `/api/v1/meta/limits` 暴露给前端读取，避免前后端阈值漂移。
   - **公开/私密访问边界**：唯一真相源为 `media_assets.visibility` 与物理存储目录前缀（`/public/` vs `/private/`，后者位于 Nginx `internal;` location 下）；绝不依赖前端隐藏路由作为安全边界。

---

## 5. Test Strategy

- **仓库既有门禁（每次提交必绿）**：
  - `python3 scripts/check_repo_hygiene.py --all`
  - `python3 scripts/check_repo_structure.py --all`
- **M1 验证**：
  - 前端：`npm run typecheck && npm run build`（零 TypeScript 错误、产物纯静态）
  - 编排与反代：`nginx -t`、`docker compose config`
  - 线上手工验收（用户执行）：主域/`art.` HTTPS 200、`anytls` 443 代理连通性复测
- **M2+ 自动化测试**：
  - Go 单元测试与表驱动测试（`go test -race ./...`）：`argon2id` 校验、白名单拦截、限流窗口、图片 Magic Bytes 校验、错误分类、`WithoutCancel` 清理路径
  - 集成测试：基于临时 PostgreSQL + Redis 容器验证 `sqlc` 查询、可见性切换、`X-Accel-Redirect` 响应头生成与未鉴权 401/403 拦截

---

## 6. Fog of War & Out of Scope

### Fog of War（留待对应里程碑启动时再实测确认，不阻塞当前架构锁定）
- **VPS1 剩余可用磁盘空间与当前 `anytls` 监听配置细节**（SNI 伪装域名、本地回环端口）：由用户在 M1 执行部署前核对后填入本机 `.env` / Nginx 实际配置，不入库。
- **是否补充纯英文短域名**：当前以 `xn--my-qc1d4t.world` 起步；若投递期觉得 Punycode 影响观感，后续可零改造加绑第二域名。
- **M4 旅行青蛙具体玩法数值、明信片触发概率与伴侣美术资产清单**：留待 M4 启动前单独做轻量产品设计。

### Explicit Non-Goals（明确不做）
- 不开放面向公众的自助注册、社区评论或第三方 OAuth 登录。
- 不在本仓库中存放任何服务器密码、SSH 私钥、TLS 私钥、数据库凭据、Clash 订阅文件或真实 IP 运维脚本执行自动化。
- 不在 VPS1（2C4G）生产环境部署单机 k8s/k3s，不把求职站稳定性暴露在单机控制面复杂度下。
- 不在 M1 引入 Node SSR 进程或重型对象存储账单。

---

## 7. External Technical Evidence (Verified 2026-12-02)

| 技术点 | 来源等级 | 官方定位（Locator） | 确认事实 |
|---|---|---|---|
| Nginx 443 SNI 分流 | Tier A | `https://nginx.org/en/docs/stream/ngx_stream_ssl_preread_module.html` | `ngx_stream_ssl_preread_module`（1.11.5+，需 `--with-stream_ssl_preread_module`）支持在不终止 TLS 的前提下通过 `$ssl_preread_server_name` 结合 `map` 与 `proxy_pass $upstream` 完成 SNI 分发。 |
| Nginx 私密文件内部转发 | Tier A | `https://nginx.org/en/docs/http/ngx_http_core_module.html` & `ngx_http_proxy_module.html` | 标记 `internal;` 的 `location` 对外部请求固定返回 404，仅接受上游返回的 `X-Accel-Redirect` 内部重定向。 |
| `sqlc` + `pgx/v5` | Tier A | `https://docs.sqlc.dev/en/latest/reference/config.html` | `sqlc` v2 支持 `engine: "postgresql"` + `sql_package: "pgx/v5"`，可生成 `Querier` 接口（`emit_interface: true`）与零反射类型安全查询代码。 |
| Gin 优雅停机 | Tier A | `https://gin-gonic.com/en/docs/server-config/graceful-restart-or-stop/` | `gin.Engine` 实现标准 `http.Handler`，挂载至 `net/http.Server` 并通过 `srv.Shutdown(ctx)` 执行有界排空停机。 |

---

## Self-Review Checklist
- [x] Zero `TODO` / `TBD` placeholders
- [x] Ladder of Reuse verified（M1 纯静态零后端；本地卷替代首期对象存储；Go 原生 SQL + `sqlc` 替代重型 ORM；单机 Docker Compose 替代单机伪高可用 k8s）
- [x] Four Known Defect Classes explicitly addressed in §4.2
- [x] All user-confirmed choices (Q1–Q7) reflected consistently with zero contradictions
