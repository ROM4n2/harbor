# 全栈安全审计报告：Harbor 个人站点

**日期**：2026-12-04　**基线**：`master @ 027ab83`（工作区干净）　**模式**：3 席并行只读审计（SINGLE-CONTEXT 综合同步）
**启用席位（3）**：`code-reviewer`（后端认证/注入）、`frontend-architect`（前端 XSS/CSRF）、`sre-resilience`（基础设施/密钥/依赖）
**跳过席位（附证据）**：`dba-optimizer` — 无索引/慢查询变更，SQL 全为静态参数化、事务锁范围已由后端席核查；`perf-profiler` — 无热循环/内存级锁/实测竞争场景；`product-ux` — 审计目标为安全边界而非用户体验旅程
**发现数**：18 项原始 → 18 项合并（三席审计范围互斥，显式确认**零重复缺陷**，故 M = N）
**评估判定**：**REJECTED (RED CARD)**（门槛不通过，不记录 `eval-pass`）　**漏洞分级**：1 个 P1 阻断项，其余 P2/P3 不阻断；本报告 P1 为最高级，不设 P0

---

## 🔴 阻断项：P1

### 1. 作品更新/删除存在跨账号 IDOR，任意登录用户可篡改或删除他人作品【CONFIRMED】

- **证据**：`router.go:170-179` 写接口仅挂 `RequireAuth`；`artwork_handlers.go:274-328` 的 `updateArtworkHandler` 与 `:416-425` 的 `deleteArtworkHandler` 虽取到 `sess`（update 在 `:248`、delete 在 `:402`），但从未比较 `existing.AuthorID` 与 `sess.UserID`；`artworks.sql:38-56` 的 `UPDATE`/`DELETE` 仅 `WHERE id = $1`；`WithArtworkTx`（`router.go:64-88`，`FOR UPDATE` 在 `:80`）只做行锁，无归属校验。
- **具体触发**：`partner` 账号从公开接口 `GET /api/v1/public/artworks` 拿到他人作品 UUID（`toArtworkResponse` 在 `:511` 回传 `ID`），然后：
  - `PATCH /api/v1/artworks/<uuid>` + `{"visibility":"public"}` → 不仅改 DB，还会触发 `MoveVisibility`（`:300`）把 owner 的 private 媒体文件物理移到 public 目录；
  - 或 `DELETE /api/v1/artworks/<uuid>` → 连带删除媒体文件（`:424` + `:439`）。
- **影响范围**：全部登录账号（白名单内的 owner/partner）可越权修改标题、描述、标签、排序、可见性及删除任意作品，含私密媒体泄露；违反设计约束「编辑/删除自己的作品」。
- **独立复核结论**：`CONFIRMED` — 已逐行验证 `sess` 可用但未被使用、SQL 无 `author_id` 条件、公开接口确实回传 ID，绕过路径完整可达。
- **修复（最小）**：在 `WithArtworkTx` 回调内对 `existing.AuthorID != sess.UserID` 返回 `httperr.NotFound`；删除路径同理；SQL 层追加 `AND author_id = $2`（新增参数 `author_id`），DB 侧兜底。
- **优先级**：**P1 立即修复**（唯一阻断项，本报告最高级）。

---

## 🟠 P2：应尽快修复（不阻断）

**2. 登录限流 key 的 IP 可由 XFF 伪造绕过** — `auth_handlers.go:32-33` 用 `c.ClientIP()`；`config.go:146` 默认信任 `127.0.0.1`；`http.conf.template:94,169` 用 `$proxy_add_x_forwarded_for` 保留客户端伪造段。触发：每次请求带随机 `X-Forwarded-For: <公网IP>`，Redis 滑动窗口 key 每次都是新的，5 次/15 分钟限制失效，仅剩 nginx 12r/m 的真实 IP 限流。影响：登录爆破成本下降，`HashIP` 审计 IP 被污染。修复：nginx 侧 `proxy_set_header X-Forwarded-For $remote_addr` 覆盖，限流 key 改用可信 `X-Real-IP`，并补充按 username 的全局限流。

**3. 示例环境文件提供可通过校验的弱默认密钥** — `deploy/compose/.env.example:14-15,19` 的占位符恰好满足 `config.go:66-72` 的「非空且 ≥32 字节」校验，`sslmode=disable`。触发：直接复制 `deploy/compose/.env.example` 部署，`HARBOR_SESSION_SECRET`（cookie HMAC 签名密钥）与 DB 口令为公开值。影响：cookie 签名可伪造（因 session ID 随机且需 Redis 命中，需组合利用，故定 P2）。修复：校验到 `change-me`/`replace-with` 前缀或长度不足时启动即失败，DB 连接强制 TLS。

**4. 禁用账号返回不同状态码导致白名单账号枚举** — `auth_handlers.go:57-77`：用户不存在→401，已禁用→403，均不需正确密码。配合第 2 项轮换 XFF 可枚举账号存在性。修复：禁用账号统一返回与密码错误相同的 401，服务端记录真实原因。

**5. `seed-user` 口令可从命令行参数泄露** — `main.go:176-183` 提供 `-password` flag。触发：运维执行时口令进入 shell history 与 `ps` 输出。影响：同主机可见者直接获得 owner/partner 口令。修复：移除该 flag，仅允许环境变量或 stdin。

**6. Argon2id PHC 参数只校验下界、无上限** — `password.go:78-85` 仅拒绝 `mem<8MiB || iter==0 || threads==0`；`:55-60` 按存储参数直接分配。触发（需 DB 写权限）：写入 `m=4294967295` 的畸形 PHC 串并诱使用户登录 → OOM/CPU DoS。修复：限制 `mem ≤ 256MiB`、`iter ≤ 10`、`threads ≤ 8`，并限制 salt/hash 长度。

**7. 审计日志详情 JSON 解析失败被静默吞掉** — `audit_handlers.go:66-69` 中 `_ = json.Unmarshal(...)`。触发：`detail_json` 非对象 JSON → 静默返回空详情且无告警。影响：取证完整性削弱。修复：检查错误并记 warn 日志。

**8. CSRF 无独立令牌，仅依赖 SameSite=Lax Cookie** — `harborApi.ts:129-135,213-224,254-275` 全部 `credentials:'include'` 且无 CSRF 头；`session.go:194-205` SameSite=Lax；`router.go:170-184` 无 CSRF 中间件。触发：跨站外部请求因 Lax 被挡，但**同站兄弟子域**（art./apex 若被注入）发起的请求会带 Cookie，可执行增删改/登出。影响：全部状态变更接口。修复：变更请求统一加 `X-CSRF-Token` 或双重提交 Cookie，服务端校验 Origin/Referer；业务允许时收紧为 `SameSite=Strict`。

**9. 上传客户端校验存在 OR 逻辑绕过** — `harborApi.ts:185-194` 的 `if (!extOk && !mimeOk)` 使扩展名合法即可跳过 MIME 校验，且仅当 `file.type` 非空才校验。触发：`evil.png` + 任意内容 + `file.type === ''`。影响：**仅前端 UX 层被绕过**，服务端 `processor.go:82-104,143-153` 魔数校验 + 强制 WebP 转码才是真实边界，不构成 RCE/XSS；实际后果为无效请求与后端资源消耗。修复：改为 `extOk && mimeOk`。

**10. API 返回的 `cover_url`/`thumb_url` 未做 scheme/host 白名单即注入 `img src`** — `harborApi.ts:66-83` 直接透传，渲染于 `ArtworkGallery.tsx:105-109` 等多处。触发：API 回传 `https://tracker.example/pixel?id=victim` → 泄露 IP/Referer。影响：生产 Nginx CSP `img-src 'self' data: blob:` 已拦截外域，实际受限；`javascript:` 在 `<img src>` 不执行，**不构成 XSS**。修复：前端仅接受同源/已知媒体域的 `http(s):`/`blob:`/`data:image/`，后端优先返回相对路径。

**11. Nginx `add_header` 继承陷阱使 API/静态响应丢失安全头** — `http.conf.template:33-39` 在 server 级定义安全头，但 `:44-51,88-96,98-110,163-191` 的 location 内或无任何 `add_header`、或只写部分，Nginx 规则导致父级安全头全部丢弃。触发：请求 `/api/v1/auth/login`、`/api/v1/public/*`、`/assets/*` 等。影响：这些响应缺失 CSP、HSTS、nosniff、X-Frame-Options、Referrer-Policy。修复：抽出公共头片段，在每个 location 显式 `include`。

**12. 全量数据库与媒体备份以默认权限明文落盘** — `backup_harbor.sh:56-57,62,66` 无 `umask`/`chmod`，`harbor-backup.service:10` 每日自动执行。触发：systemd 默认 `umask 0022` → 产物 0644。影响：主机任意本地用户可读用户表、密码哈希、审计日志及全部媒体。修复：脚本开头 `umask 077`，`DEST_DIR` 设 0700、产物 0600。

**13. harbor-web 以 root + host 网络运行，无 cap_drop / 无资源限制** — `docker-compose.yml:16` 的 `network_mode: host`，web 段（`:2-40`）无 `user`/`cap_drop`/`deploy.resources`；`Dockerfile.web:10-13` 无 `USER`。对比 API 容器（`:54-59,82-86`）已有 `cap_drop: ALL` 与上限。影响：nginx 被攻破时横向移动与 DoS 面扩大。修复：加 `cap_drop: [ALL]` + `cap_add: [NET_BIND_SERVICE]`、非 root 运行、资源上限，评估改 bridge + 显式端口映射。

**14. 容器镜像仅用可变 tag，未固定 digest** — `docker-compose.yml:95,125`、`Dockerfile.api:1,10`、`Dockerfile.web:1,10`、`backup_harbor.sh:65`。触发：上游 tag 被重指或构建缓存投毒。影响：供应链劫持可污染 API/Web/备份链路。修复：改用 `@sha256:` 摘要固定或内网仓库 + 签名校验。

---

## 🟡 P3：低危加固

| # | 发现 | 证据 | 触发/影响 | 修复 |
|---|---|---|---|---|
| 15 | 生产未显式设置 Gin `ReleaseMode` | `router.go:152` 仅 `gin.New()`；`gin.SetMode` 只在测试文件出现 | 未设 `GIN_MODE=release` 时启动打印路由表到日志 | `main.go` 启动处显式 `gin.SetMode(gin.ReleaseMode)` — **已修复并复核（Wave 1）**：`server/cmd/harbor-api/main.go:68` 已在 `runServe` 入口调用 `gin.SetMode(gin.ReleaseMode)` |
| 16 | ACME 文档用真实 AK 前缀占位符 | `deploy/acme/README.md:20` 的 `LTAI...`（带省略号，非真实凭据） | 可能被误复制为有效值；实际密钥从 env/`myali.env` 读取，无内联 | 改为 `<ALIYUN_AK_ID>` 等无歧义占位符 — **已修复并复核（Wave 1）**：`deploy/acme/README.md:20` 已替换为 `'<ALIYUN_AK_ID>' '<ALIYUN_AK_SECRET>'` |
| 17 | TLS cipher suite 未显式加固 | `http.conf.template:30,65,124` 仅指定协议版本 | TLS1.2 可能协商到 CBC 套件（Alpine 默认较安全，低危） | 显式 `ssl_ciphers` 限定 ECDHE+AESGCM/CHACHA20 — **已修复并复核（Wave 1）**：`deploy/nginx/http.conf.template:34,48,84,142` 全四处 HTTPS `server` 块均已显式配置 `ECDHE-ECDSA/RSA-AES128-GCM-SHA256 / AES256-GCM-SHA384 / CHACHA20-POLY1305` |
| 18 | 恢复演练从可写状态文件取目录，tar 解压无条目校验 | `harbor-restore-drill.service:10`、`restore_harbor.sh:106` | 状态文件或备份被篡改（结合第 12 项降低门槛）→ 任意路径写入 | 校验 `snapshot_dir` 在预期根目录内；解压加 `--no-same-owner --no-same-permissions` 并预检成员路径 — **已修复并复核（Wave 1）**：`deploy/systemd/harbor-restore-drill.service:10` 已校验 `snap.parent == root`，`scripts/restore_harbor.sh:104-125` 已增加 `tar -tvzf` 软硬链接检查、`tar -tzf` 绝对路径与 `..` 检查，以及 `--no-same-owner --no-same-permissions` 解压参数 |

---

## 已验证有效的安全控制（有物理证据，非臆测）

- **SQL 注入**：`server/sql/queries/*.sql` 与 `internal/db/*.sql.go` 全为静态 SQL + `$n` 参数，无动态排序/字段拼接。
- **文件上传/路径遍历**：`media/store.go:172-182,233-255` 严格拒绝 `\`、`..`、前导 `/`、NUL 并用 `filepath.Rel` 复核；文件名 UUID 化；`processor.go` 纯 Go 解码（无 `exec`）、魔数校验 + 尺寸/像素/大小上限。
- **会话**：`session.go:75` 32 字节 CSPRNG、`:252` 常量时间 HMAC 比较、HttpOnly/Secure/SameSite=Lax、Redis 故障 fail-closed。
- **错误处理**：`httperr.go:157-165` 仅返回通用消息 + request_id，栈信息只进日志，未发现密码/token 回显。
- **XSS**：全量搜索 `dangerouslySetInnerHTML|innerHTML|eval|new Function|document.write` 在 `web/src` 仅命中测试断言；服务端数据均为 JSX 文本子节点（React 自动转义），Nginx 三处部署 `script-src 'self'`。
- **敏感信息**：前端 `localStorage|sessionStorage|document.cookie|console.*` 0 命中，无硬编码凭据；部署脚本 AK/Secret 无内联。
- **点击劫持/开放重定向**：CSP `frame-ancestors 'none'` + `X-Frame-Options`；跳转目标全为硬编码常量，无 URL 参数回流。
- **依赖**：gin v1.10.0、pgx v5.7.2、x/crypto v0.59.0、react 19.3.1、vite 6.4.6、react-router 7.18.7，均为近年版本，无老 lodash/axios。

---

## 共识行动计划（按优先级排序）

行动计划的分级标签与上文各发现的分级严格一致（#1=P1，#2–#14=P2，#15–#18=P3）：

1. **【P1】** 修复 IDOR（#1）：`artwork_handlers.go` 的 update/delete 增加 `AuthorID` 归属校验 + SQL 追加 `author_id = $2` 兜底；补一条「partner 不能改 owner 作品」的回归测试。
2. **【P2】** 收敛 XFF 信任链（#2、#4）：nginx 覆盖 `X-Forwarded-For`，限流 key 改用可信 IP + 按 username 限流；禁用账号统一 401。
3. **【P2】** 密钥管理（#3、#5）：`deploy/compose/.env.example` 占位符改为启动即拒绝的值；移除 `seed-user -password`；DB 强制 TLS。
4. **【P2】** 备份权限（#12）：脚本开头 `umask 077`、`DEST_DIR` 0700、产物 0600。
5. **【P2】** 请求边界（#8、#9、#10）：CSRF 令牌（自定义头 + Origin/Referer 校验）；上传校验改 `&&`；URL scheme/host 白名单。
6. **【P2】** 部署加固（#11、#13、#14）：Nginx 安全头按 location 显式 `include`；web 容器降权 + 资源限制；镜像 digest 固定。
7. **【P2】** 健壮性（#6、#7）：Argon2id 参数上限；审计 JSON 解析失败记 warn 日志。
8. **【P3】** 低危加固（#15、#16、#17、#18）：Gin ReleaseMode、TLS cipher、ACME 占位符命名、恢复演练 `snapshot_dir` 路径校验与 tar 条目预检。

**Reuse Ladder Check**：上述方案均复用现有机制（Gin Context 的 session、`httperr.NotFound`、已有 nginx include 模式、`context.WithoutCancel` 回滚），**零新增第三方依赖**。

---

## Residual Unknowns（本环境无法物理验证）

- 未启动服务做动态渗透；IDOR/XFF 绕过为代码 + 部署配置的静态推导，未实测 HTTP 响应。
- 无法离线查询 OSV/NVD，依赖 CVE 仅按版本号判断（前端锁定版本已列出）。
- 工作区不含生产 `.env`、`/root/.acme.sh/myali.env`、`latest-status.json`，真实密钥强度/外发目标未验证。
- 无法执行 `docker inspect`/`ps`，容器运行时 UID、能力集、host 网络暴露面未在运行态核实。
- 生产实际生效的 Nginx 配置是否与模板一致、TLS 私钥/证书链强度未核实。

**Read Scope**：后端席 32 个文件（全 `server/internal` + `cmd` + `sql` + `migrations`，关键行号已逐条标注）；前端席 45 个文件（`web/src` 全量 + 3 个 HTML + `vite.config.ts` + `package*.json`）；基础设施席 32 个文件（`deploy/` 全量 + `scripts/` + `media/*` + 依赖清单）。三席均另交叉读取了对方域的少量文件用于风险校准（已在各自清单中标注）。

**本次审计严格只读，未修改任何生产文件；因存在 1 个已确认的 P1 阻断项，不记录 `eval-pass`。** 请按行动计划第 1 项修复后重新审计。

---

## 闭环复核记录（2026-12-06）

- **P1 (#1)**：已在后续 PR #6 修复并合入 `master`。
- **P2 (#2–#14)**：已在后续 PR #7（及 #6 部分联动）修复并合入 `master`（其中 #13/#14 在 PR #12 `proxy-edge` 分离中继续保持）。
- **P3 (#15–#18)**：2026-12-06 对照仓库现状逐项代码复核全部确认闭环（证据见上表第 15–18 项）。至此本报告 18 项发现**全部闭环**。
