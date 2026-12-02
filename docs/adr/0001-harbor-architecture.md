---
title: "ADR-0001: Harbor 总体架构、端口复用、技术栈与单机/k8s 边界"
date: 2026-12-02
status: accepted
decision-makers: Harbor Owner
---

# ADR-0001: Harbor 总体架构、端口复用、技术栈与单机/k8s 边界

## 1. Context and Problem Statement
Harbor 需要同时承载三条差异明显的目标（「一鱼多吃」）：
1. **U1 求职门面**：用户正处于计算机岗位投递期，需要面试官 3 秒内可浏览的稳定 HTTPS 站点；
2. **U2 伴侣共创空间**：伴侣无计算机背景但具备设计专业背景，需要独立的公开作品集与受保护的私密草稿/游戏空间；
3. **U3 工程练习场**：系统练习 Nginx、PostgreSQL、Redis、Docker 与 k8s。

现有硬约束：唯一长期在线主机 VPS1 为 **2C4G（Ubuntu）**，且 **443 端口已被现有自建 `anytls` 代理占用**；VPS2（Azure 日本）按预算开关机；所有服务器/DNS/证书操作由主人本人执行，仓库严禁存放凭据。需要在不拖延求职期上线的前提下，锁定难以轻易逆转的入口、技术栈、存储与编排边界。

## 2. Decision Drivers
- **求职窗口优先**：M1 必须最快上线且极度稳定，不能被后端、账号或 k8s 排障阻塞。
- **场景隔离不串味**：面试官入口与伴侣设计师作品集入口各自独立专业，私密草稿物理隔离。
- **高含金量技术练习**：每个引入组件（Nginx / PG / Redis / Docker / k8s）必须承担真实工程职责，经得起资深面试官追问“为什么用”。
- **单机资源与维护成本可控**：2C4G 内存留足安全余量，零额外云存储月租，单人可维护。

## 3. Considered Options

### 维度 A：入口形态与 443 共存
- **Option A1（选定）：多子域隔离 + Nginx `stream` 层 443 SNI 分流**
  - 主域为求职门面，`art.` 为伴侣公开作品集，`space.` 为私密区与游戏；Nginx 监听 443 并启用 `ssl_preread on` 按 `$ssl_preread_server_name` 分发至本地 Web 或 `anytls`。
  - **Pros**：双方对外链接各自干净独立；网站与代理共享标准 443（抗企业内网封锁）；直接练习 Nginx 四层+七层与泛域名证书。
  - **Cons**：Nginx 必须包含 `ngx_stream_ssl_preread_module`，首次配置与排障复杂度高于单层反代。
- **Option A2（弃用）：单域名子路径（`/`、`/studio`、`/space`）+ `anytls` 迁出 443**
  - **Pros**：部署最简单，无需泛域名证书或 SNI 分流。
  - **Cons**：伴侣作品集观感上沦为附属子栏目；VPS1 代理失去 443 穿透能力。

### 维度 B：前后端技术栈
- **Option B1（选定）：前端 React + TypeScript + Vite + Tailwind CSS；后端 Go + Gin + `pgx/v5` + `sqlc` + `go-redis` + PostgreSQL + Redis**
  - **Pros**：M1 前端纯静态直出零后端内存开销；后端 Go 性能高、内存极低，贴合云防/后端与通用开发岗位；`sqlc` 强制写原生 SQL 且编译期类型安全；一套 React/TS 覆盖 M1–M4（含 M4 旅行青蛙交互）。
  - **Cons**：需维护 TypeScript 与 Go 两套语言工具链；纯 SPA 首屏 SEO 弱于 SSR。
- **Option B2（弃用）：Next.js 全栈 SSR 或 Python FastAPI / Rust Axum**
  - **Pros**：Next.js 单语言且自带 SSR；FastAPI 贴合 Python Agent；Rust Axum 无 GC 性能极限。
  - **Cons**：Next.js 与 Go 并存会造成双后端内存浪费；FastAPI 在高性能云原生/云防叙事上弱于 Go；Rust 显著拉长投递期开发周期。

### 维度 C：生产编排与 k8s 边界
- **Option C1（选定）：VPS1 生产用 Docker Compose + 本地 `kind` 与按需开机 VPS2 独立演练 k8s**
  - **Pros**：2C4G 生产内存占用低、故障恢复快，绝不把投递期求职站搞挂；演练场可使用同一镜像做真多节点 k8s 实战，且能正面回应“单机不上伪高可用 k8s”的面试拷问。
  - **Cons**：需要并行维护 `deploy/compose/` 与 `deploy/k8s/` 两套编排清单。
- **Option C2（弃用）：VPS1 生产直接部署单机 k3s**
  - **Pros**：线上流量真实跑在 k3s 内。
  - **Cons**：单机控制面常驻消耗数百 MB 内存且无真实高可用，任何网络/Ingress 故障直接中断线上简历访问，并与 443 `stream` 分流产生额外端口协调负担。

### 维度 D：媒体存储、私密隔离与仓库形态
- **Option D1（选定）：VPS1 本地持久化卷 + Go 自动 WebP 压缩 + Nginx `X-Accel-Redirect` 私密鉴权转发 + 定时异地备份 + 单仓 Monorepo（M4 同底座游戏）**
  - **Pros**：2 人体量零额外对象存储费用与密钥管理面；`X-Accel-Redirect` 零拷贝转发私密图兼具安全性与面试含金量；Monorepo 降低单人维护成本；代码层抽象 `MediaStore` 保留迁 R2/OSS 退路。
  - **Cons**：本地磁盘依赖定时异地备份保障持久性；国内访问大图带宽受 VPS1 出口上限约束（通过自动 WebP + 缩略图缓解）。
- **Option D2（弃用）：首期直连对象存储（R2/OSS）+ 文档/前后端/游戏分仓管理**
  - **Pros**：存储无限扩展、自带 CDN、仓库物理隔离。
  - **Cons**：前期引入外部账号/AKSK/跨域与计费复杂度，单人多仓同步摩擦大。

## 4. Decision Outcome
选定 **Option A1 + B1 + C1 + D1**，并拆分为 **M1（静态求职门面紧急上线）-> M2（Go/PG/Redis 伴侣空间）-> M3（独立 k8s 演练）-> M4（旅行青蛙共创游戏）** 四期演进。该组合在投递期交付速度、线上稳定性、伴侣非技术使用体验与核心后端/云原生练习深度之间取得最优平衡。

## 5. Consequences and Trade-offs
- **Positive**：
  - M1 无需等待后端与数据库即可快速绿锁上线，抓住求职窗口；
  - 面试官与伴侣作品集入口完全隔离，互不干扰；
  - Nginx SNI 分流、`X-Accel-Redirect`、PostgreSQL 原生 `sqlc`、Redis 安全限流与独立 k8s 演练均为真实可验证的工程卖点。
- **Negative（及缓解措施）**：
  - **443 SNI 分流排障门槛提高**：通过先在配置模板中固化 `nginx -t` 检查、保留回滚到独立端口的操作手册缓解；
  - **本地媒体卷存在单盘丢失风险**：通过 M2 强制配套定时 PostgreSQL dump + 媒体目录增量异地备份脚本，并将一次恢复演练纳入 M2 验收硬指标缓解；
  - **Compose 与 k8s 清单存在配置漂移风险**：两者共享同一套 Dockerfile 与环境变量契约（`.env.example`），在 M3 验收时核对镜像标签与配置键一致性。
- **Compliance Guardrail**：
  - 仓库门禁 `scripts/check_repo_hygiene.py --all` 与 `scripts/check_repo_structure.py --all` 持续拦截大文件、本机路径与代码退化；
  - `deploy/nginx/` 中私密媒体路径必须声明 `internal;` 并由集成测试验证未登录直连返回 401/404；
  - 所有容器镜像与配置模板严禁硬编码密码、私钥或订阅文件（仅允许 `.env.example` 占位符）。

## 6. Amendments
- **2026-12-03（由 [ADR-0002](0002-harbor-post-m2-evolution.md) 修订）**：
  - **Option A1 入口细化**：Apex 根路径 `/` 调整为 Harbor 导航门户，求职门面独立挂载在主域子路径（如 `/cv`）供简历直链分享且保持 100% 职业纯净；`art.` 与 `space.` 子域隔离及 443 SNI 分流保持不变。
  - **§4 里程碑顺序重排**：M2 之后调整为 `M2.5（轻量生产护栏 + 前端分层与门面/作品集可交付） -> M3（U2 私密空间深化） -> M4（k8s 演练 / 旅行青蛙）`。
