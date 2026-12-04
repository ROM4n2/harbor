---
title: "ADR-0002: Harbor 后 M2 演进路线、前端分层、实时选型、轻量生产化与只读 MCP 边界"
date: 2026-12-03
status: accepted
decision-makers: Harbor Owner
supersedes: "Partial amendment to ADR-0001 (Option A1 apex layout & Section 4 milestone ordering)"
---

# ADR-0002: Harbor 后 M2 演进路线、前端分层、实时选型、轻量生产化与只读 MCP 边界

## 1. Context and Problem Statement
Harbor 已完成 M1（Nginx 443 SNI 分流与泛域名 HTTPS 静态上线）与 M2（Go/Gin + PostgreSQL + Redis 真后端、白名单登录、WebP 媒体管线、`X-Accel-Redirect` 私密隔离、429 限流、备份/恢复演练，四服务 Compose 且 API 仅绑 `127.0.0.1`）。

当前仓库呈现三个现实张力，必须在启动下一阶段开发前锁定不可逆边界：
1. **前端结构失衡**：`space.`（`SpaceApp.tsx` 561 行）与 `art.`（`ArtApp.tsx`）虽已接通真实 Go API，但缺乏路由/服务端状态/无障碍原语分层，且 `ArtApp.tsx` 在 API 异常或公开作品为空时会静默回退至 `src/data/artworks.ts` 假数据；主域 `PortfolioApp.tsx` 仍为占位静态 demo。
2. **双线目标优先级冲突**：U1 求职门面/作品集存在硬时效窗口，U2 伴侣私密空间希望扩展帖子/相册/留言/游戏，同时线上已承载伴侣真实上传数据，急需最小生产护栏（CI、定时备份告警、主机安全）防止回归与数据丢失。
3. **新增能力边界待定**：主域是否增加导航门户、是否引入实时推送、如何以最小攻击面接入本机 Gemini CLI + MCP，以及如何将视觉设计系统与后端/架构契约解耦。

本决策基于 VPS1 2C4G 单机存量约束（现有四服务容器内存上限约 1.6 GB，`harbor-web` 已配置 `ulimits.nofile: 65536`）完成拍板，并对 [ADR-0001](0001-harbor-architecture.md) 的主域入口形态与里程碑顺序作显式修订。

## 2. Decision Drivers
- **求职窗口与数据安全优先**：先让门面与作品集达到可投递交付态，并用最小成本护栏保住伴侣真实上传数据。
- **两栋楼 + 桥（契约先行、视觉解耦）**：API 契约与前端系统分层独立于视觉设计系统；视觉调性、字体、配色、间距与动效交由后续项目级 UI Design Skill 独立迭代，不绑架后端契约。
- **严格遵循 Ladder of Reuse（YAGNI）**：2 人站点拒绝常驻 Node SSR、全双工 WebSocket 先行、单机重型 Prometheus/Grafana 栈与不必要的公网第二 IP。
- **物理级安全边界**：AI/MCP 权限、私密媒体隔离与求职页面职业纯净度均由基础设施/权限模型物理保证，不依赖前端隐藏或 Prompt 自律。

## 3. Considered Options

### 维度 A：里程碑重排（修订 ADR-0001 §4 演进顺序）
- **Option A1（选定）：`M2.5（轻量生产护栏 + 前端分层与门面/作品集可交付） -> M3（U2 私密空间深化） -> M4（k8s 演练 / 旅行青蛙）`**
  - **Pros**：优先交付求职可分享链接并补齐 CI/定时备份防丢数据；在稳固的前端分层骨架上再进入 M3 扩展帖子/相册/留言，避免在 561 行单文件上堆叠返工。
  - **Cons**：U2 私密新功能与 U3 k8s 演练相对顺延 1 个短周期。
- **Option A2（弃用）：直接进入 M3 私密空间深化，或维持 ADR-0001 原计划先做 k8s 演练**
  - **Pros**：短期更快满足单条诉求（陪伴或云原生演练）。
  - **Cons**：在缺乏 CI/自动备份和前端分层的前提下扩功能会放大返工与数据丢失风险；先做 k8s 会拖延求职门面正式交付。

### 维度 B：Apex 主域定位与渲染架构（部分修订 ADR-0001 Option A1，维持 Option B1）
- **Option B1（选定）：Apex `/` 改为 Harbor 导航门户 + 求职门面挂载主域子路径（如 `/cv`）+ 保持 Vite MPA 纯静态直出（零 Node SSR）**
  - **Pros**：简历 PDF 直接放子路径直链（如 `https://xn--my-qc1d4t.world/cv`），面试官 0 额外跳转且页面 100% 职业纯净；访问根域可进入 Harbor 导航门户；沿用 Nginx 静态直出零常驻 Node 内存开销。
  - **Cons**：需在 Nginx 主域配置静态子路径回退规则并明确隔离 `/cv` 导航栏（禁止出现 `space.`/情侣入口），且修订了 ADR-0001 Option A1“根域即求职门面”的表述。
- **Option B2（弃用）：主域坚持纯求职无导航门户，或引入 Next.js/Astro Node SSR 服务**
  - **Pros**：根域零分支或自带动态 SSR SEO。
  - **Cons**：缺少统一品牌入口；Node SSR 在 2C4G 单机上与 Go 形成双后端内存浪费，而求职直链场景并无动态搜索引擎爬取需求。

### 维度 C：前端架构分层、组件原语与数据真相源
- **Option C1（选定）：分层架构 + Tailwind v4 / shadcn 源码所有权模式 + 动静分治数据真相源**
  - 架构按 `src/shared/`（API client / tokens / 无障碍原语）、`src/features/`（按业务域拆分）、`src/apps/`（`apex`/`art`/`space` 入口壳）组织；引入轻量路由与服务端状态层（如 TanStack Query），仅对高难无障碍交互（Dialog/Lightbox、Tabs、Select、Toast、Dropdown）按需拷贝 shadcn/ui（底层 Radix/Base UI 原语）至仓内 owned 目录，视觉规范交由项目级 UI Design Skill 定义。
  - **动静分治**：`art.` 与 `space.`（作品、M3 帖子/相册/留言、M4 游戏）100% 走 Go API + PostgreSQL 契约并**移除 `art.` 生产态假数据静默回退**；主域 `/` 与 `/cv` 保持 Git 静态强类型内容（TS/Markdown），零后端/DB/Redis 运行时依赖。
  - **Pros**：求职 `/cv` 即使在后端维护或 DB 抖动时仍 100% Nginx 静态秒开；组件源码完全归仓库掌控，完美适配设计师迭代与项目级 UI Skill。
  - **Cons**：前端引入少量运行时依赖（路由、Query、部分 headless 原语），需在 `dfs-plan` 锁定与 React 19 / Tailwind v4 的版本兼容性。
- **Option C2（弃用）：零依赖全手写所有无障碍交互与缓存，或引入 AntD/Mantine 并全站 CMS 化入库**
  - **Pros**：前者依赖极少，后者后台搭建快且简历可网页编辑。
  - **Cons**：全手写弹窗焦点陷阱/键盘导航与异步竞态易出隐蔽 Bug；重型封闭组件库与 Tailwind v4 及设计师风格严重冲突；全站入库会给低频修改的求职门面引入不必要的后端故障面。

### 维度 D：实时与互动通信选型
- **Option D1（选定）：REST + 窗口聚焦自动刷新为基线 -> 按需引入 SSE（单向服务端推送）-> 仅在明确做双人同屏实时协作/对战时升级 WebSocket**
  - **Pros**：SSE 走标准 HTTP，直接复用现有 `HttpOnly` Cookie 鉴权与 Nginx 反代（单 `location` 关闭 `proxy_buffering`），浏览器 `EventSource` 原生支持断线重连与 `Last-Event-ID`；完全匹配 2 人私密通知与旅行青蛙时间戳状态机。
  - **Cons**：单向推送（写操作走标准 REST），不支持高频双向帧同步。
- **Option D2（弃用）：现阶段直接建设 WebSocket 全双工网关**
  - **Pros**：一步支持未来高频实时聊天或同屏联机。
  - **Cons**：2 人异步场景下提前承担 WS 协议升级、心跳、连接状态管理与反代调优复杂度，违背 YAGNI。

### 维度 E：生产化护栏（M2.5）与单机扩展纵深
- **Option E1（选定）：轻量零重债生产护栏 + 单机 Compose 留缝扩展**
  - **CI**：GitHub Actions 运行 `AGENTS.md` 全套仓库门禁、Go `-race`/vet 与 Web typecheck/test/build，严守红线**不做远程 SSH 自动部署**。
  - **备份与演练**：VPS1 宿主机 `systemd timer` 定时执行 `scripts/backup_harbor.sh`（修复 `RCLONE_REMOTE` 配置但 `rclone` 缺失时的静默跳过缺陷），配套月度临时容器自动跑 `restore_harbor.sh` 烟测校验。
  - **监控与安全**：外部 HTTP 拨测（主域/`art.`/`/healthz`）+ 宿主机磁盘/备份新鲜度 Webhook 告警；`fail2ban` + `unattended-upgrades`（仅安全补丁）。
  - **扩展纵深**：生产维持单机 Compose（`harbor-api` 无状态、Redis 管状态、`MediaStore` 接口留缝迁 R2/OSS，M4 `deploy/k8s/` 保留多副本演练路径）；443 抖动断 SSH 固化为本机 Clash 对 VPS1 走 `DIRECT` 规则。
  - **Pros**：2C4G 零新增重型常驻监控栈内存负担，直接补齐回归拦截与备份持久性验证。
  - **Cons**：缺少细粒度时序指标面板（指标趋势需靠结构化日志与外部拨测历史查看）。
- **Option E2（弃用）：VPS1 自建 Prometheus + Grafana + Loki + Alertmanager 全套监控栈**
  - **Pros**：可观测可视化维度丰富。
  - **Cons**：常驻内存开销大，易在 2C4G 宿主机上导致监控组件先于业务 OOM 或挤压业务余量。

### 维度 F：AI 智能体（MCP）接入与安全边界
- **Option F1（选定）：严禁公网暴露，采用 `127.0.0.1` Loopback + SSH 隧道（或 SSH `stdio`）+ 物理级 Strict Read-Only MCP**
  - **网络**：本机 Gemini CLI/API 复用 Ed25519 SSH 密钥通道访问 VPS1 本机回环 MCP Server，**不购买或暴露公网第二 IP**。
  - **权限**：PostgreSQL 创建独立只读角色 `harbor_ro`（`default_transaction_read_only = on`、`statement_timeout = 3s`），仅授予业务表/脱敏视图 `SELECT` 且**物理排除 `users.password_hash`**；MCP 仅暴露参数化只读工具（健康摘要、作品元数据统计、脱敏审计日志、最新备份校验状态、脱敏服务日志），禁止任意 SQL、任意 Shell 及读取 `.env`/私钥/证书/私密媒体原文件。
  - **Pros**：零公网新增攻击面与 IP 成本；即使发生 Prompt Injection 或模型误判，破坏半径被数据库角色与挂载边界物理锁死在只读。
  - **Cons**：不支持无 SSH 能力的纯云端外部 Agent 直连；写操作/运维变更仍需人工确认后走常规 CLI/Web API。
- **Option F2（弃用）：独立公网第二 IP + HTTPS/mTLS 暴露读写混合 MCP**
  - **Pros**：支持云端 Agent 直连且可由 AI 自动执行写操作。
  - **Cons**：显著扩大公网攻击面、增加证书/Token 运维负担与费用，且放大 Prompt Injection 导致生产删改数据的风险。

## 4. Decision Outcome
选定 **Option A1 + B1 + C1 + D1 + E1 + F1**。该组合以“求职门面零故障可交付 + 伴侣真实数据可恢复 + 前端分层与项目级 UI Skill 解耦 + AI 只读零公网暴露”为核心不变量，为 M2.5、M3 与 M4 奠定可独立演进的边界。

### Four Known Defect Classes 强制预检结论
1. **Error-classification width（错误分类宽度）**：
   - `art.` 移除静默 `catch` 回退假数据：严格区分 `200 空列表`（合法空态）与 `503`/网络失败（明确可重试提示）；
   - `scripts/backup_harbor.sh` 修正 `RCLONE_REMOTE` 非空但 `rclone` 缺失的场景：归类为配置错误（Permanent）并立即非零退出触发告警，禁止静默跳过并输出 `[PASS]`；
   - MCP 工具区分参数/越权错误（Permanent 拒答）与 DB/SSH 超时（Retryable 并记录 `statement_timeout` 根因）。
2. **Cancelled-context teardown（取消上下文收尾写入）**：
   - M3 SSE 客户端断连或 `SIGTERM` 时，退订清理与收尾状态写入必须使用 `context.WithoutCancel(ctx)` 配合有界短超时（`5s`），防止 goroutine 泄漏；
   - MCP 会话中止时依赖 `ctx` 取消 + PostgreSQL `statement_timeout` 释放查询连接，审计收尾采用 detached context。
3. **Progress semantics（绝对状态进度语义）**：
   - 备份监控以最新有效快照的绝对 UTC 时间戳（`last_verified_backup_utc`）、`SHA256SUMS` 与月度恢复烟测状态为准（如超 26h 无有效快照即告警），不以单次 cron 执行 delta 判定健康；
   - M3 帖子/相册计数与 M4 游戏进度全部由 PostgreSQL 持久化绝对状态推导。
4. **One rule, two implementations（同一规则单一事实源）**：
   - GitHub Actions CI 直接执行 `AGENTS.md` 定义的仓库脚本，不在 workflow 中复制第二套检查规则；
   - MCP 只读边界由 PostgreSQL `harbor_ro` 权限与容器/文件系统隔离强制实施，不依赖 Prompt 口头声明；
   - 主域 `/` 与 `/cv` 子路径规则在 Nginx 配置模板与前端路由契约测试中单点对齐。

### 明确隔离范围（Out of Scope / 留待后续阶段）
- **视觉设计系统细节**（设计调性、字体、配色、间距、动效）：不属于本 ADR 范围，在 M2.5 架构计划落地前/中由独立的项目级 UI Design Skill 定义。
- **M3 私密空间详细表结构**（帖子/相册/留言具体字段与互动流程）及 **M4 旅行青蛙玩法数值**：留待对应里程碑启动 `dfs-plan` 前按契约细化。

## 5. Consequences and Trade-offs
- **Positive**：
  - 面试官直连 `/cv` 享受纯静态零后端故障面体验，同时根域拥有完整 Harbor 门户；
  - 伴侣真实上传数据在 M2.5 即获得定时异地备份、失败告警与月度恢复烟测保护；
  - 前端分层 + shadcn 原语所有权模式让后续引入项目级 UI Skill 换皮/精修时，后端 Go API 零改动；
  - 本机 Gemini CLI 通过 SSH 只读 MCP 获得运维与数据可观测能力，同时零公网暴露面。
- **Negative（及缓解措施）**：
  - **Nginx 与前端路由联动复杂度略增**：主域引入 `/` 与 `/cv` 等子路径后，若 Nginx `try_files` 配置不当会导致刷新子路径 404；通过补充边缘校验脚本用例与 Nginx 配置测试缓解。
  - **前端新增依赖维护面**：引入路由、Query 与少量 Radix/Base UI 原语后需维护与 React 19 / Tailwind v4 的版本兼容；通过 `dfs-plan` 锁版本与 CI `npm run typecheck && npm test && npm run build` 兜底。
  - **无重型时序监控面板**：排障深度受限于结构化日志；通过保留 Go 结构化 JSON 日志（含 `request_id`、`error_class`）与只读 MCP 日志摘要工具缓解。
- **Compliance Guardrail**：
  - GitHub Actions CI 对所有 PR/push 强制执行 `check_repo_hygiene.py --all`、`check_repo_structure.py --all`、`verify_m1_edge.py`、`verify_m2_stack.py`、`go test -race ./...`、`go vet ./...`、`npm run typecheck && npm test && npm run build`；
  - `ArtApp` 单元测试断言 API 返回 503 或空数组时绝不渲染 `src/data/artworks.ts` 假数据；
  - `/cv` 页面组件测试断言页面内不渲染指向 `space.` 的私有入口链接；
  - MCP 数据库集成测试断言 `harbor_ro` 执行 `INSERT`/`UPDATE`/`DELETE` 或读取 `users.password_hash` 必遭 PostgreSQL 拒绝。
