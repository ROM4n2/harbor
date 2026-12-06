# Harbor · 港湾

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Harbor CI](https://github.com/ROM4n2/harbor/actions/workflows/ci.yml/badge.svg)](https://github.com/ROM4n2/harbor/actions/workflows/ci.yml)
[![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8.svg)](server/go.mod)
[![React 19 + TypeScript](https://img.shields.io/badge/Web-React%2019%20%2B%20TS-61DAFB.svg)](web/package.json)

**简体中文** | [English](README.en.md)

个人多用途站点平台（Monorepo）。域名：`xn--my-qc1d4t.world`（输入习惯写作 `my小宇.world`）。

状态：**M2 / Wave 1 已落地**——静态求职门面（主域 `/` 与 `/cv`）、公开设计作品集（`art.` 动态接入）、伴侣共创工作台（`space.` 白名单登录、三步 WebP 上传与公开/私密分区）、Go + PostgreSQL + Redis 后端、Nginx L4 SNI 分流与 `X-Accel-Redirect` 全栈编排，以及零常驻只读运维 MCP（`harbor-mcp`）。

## 子域与入口映射

| 入口 | 定位 | 后端与媒体边界 |
|---|---|---|
| `https://xn--my-qc1d4t.world/` & `/cv` | 静态门户与求职门面（Tower Command Bridge） | 纯静态直出，零后端会话依赖 |
| `https://art.xn--my-qc1d4t.world/` | 公开设计作品集（Raw Concrete Museum） | 只读消费 `/api/v1/public/` |
| `https://space.xn--my-qc1d4t.world/` | 伴侣私密共创工作台（Curatorial Desk） | 反代 `/api/` + `internal;` `/_private_media/` 鉴权分发 |
| `proxy-edge` (`443` L4 SNI) | `ssl_preread` 边缘入口 | 同端口隔离站点流量与 `HARBOR_PROXY_SNI` |

## 决策表（ADR-0001 — ADR-0004）

| 维度 | 选定方案 | 演进与边界 |
|---|---|---|
| 入口与 443 共存 | 多子域隔离（主域 `/` 门户 + `/cv` 求职门面 / `art.` / `space.`）+ Nginx `stream` 443 SNI 分流 | 与现有代理共享 443；`/cv` 纯职业静态直出；`art.` 消费 `/api/v1/public/`，`space.` 反代 `/api/` 与 `internal;` 私密媒体 |
| 前端技术栈与分层 | React + TS + Vite MPA + Tailwind v4 + 分层架构（`shared`/`features`/`apps`）+ 按需 shadcn 原语 | 零 Node SSR；动静分治（主域 Git 静态，`art.`/`space.` 全量走 Go API 且禁假数据兜底）；视觉规范交项目级 UI Skill |
| 后端与实时选型 | Go + Gin + `pgx/v5` + `sqlc` + `go-redis` + PostgreSQL + Redis；REST -> 按需 SSE -> 同屏才 WS | 白名单 `argon2id` 登录、Redis 滑动窗口防爆破限流、单端/全端会话吊销；M3/M4 优先 REST/SSE |
| 编排、生产化与安全 | VPS1 单机 Compose + GitHub Actions CI + `systemd timer` 定时备份/月度恢复烟测 + 外探/Webhook + `fail2ban` | 严禁自动远程部署；本地 `kind` + VPS2 演练 k8s；AI/MCP 仅限 `127.0.0.1` + SSH 隧道与 PG `harbor_ro` 物理只读 |
| 媒体与仓库形态 | 本地持久化卷 + 零 CGO WebP 转码/缩略图 + `X-Accel-Redirect` + 定时异地备份 | 预留 `MediaStore` 抽象迁 R2/OSS；Apache-2.0 开源代码 + `NOTICE` 保留底板与个人文案权利（ADR-0004） |

## 目录

```text
docs/     文档索引、需求与规格 (specs/)、架构决策 (adr/)、部署运维 (runbooks/) 与审计报告 (reports/)
web/      React + TS + Vite + Tailwind 前端（MPA 多子域入口）
server/   Go + Gin + sqlc + pgx + go-redis 后端、SQL 迁移与 harbor-mcp
deploy/   Nginx stream/http 模板、Dockerfile.web/api、Docker Compose、systemd 与 k8s 模板
scripts/  仓库门禁脚本（hygiene / structure）、边缘/全栈/k8s 校验与备份恢复脚本
```

## 快速开始与本地门禁

```bash
# 1. 配置本地 pre-commit 钩子（推荐）
git config core.hooksPath .githooks

# 2. 启动本地后端 / 前端开发（详见 docs/runbooks/2026-12-02-m2-deployment-runbook.md）
cp deploy/compose/.env.example deploy/compose/.env   # 填入强随机开发凭据（严禁提交 .env）
npm --prefix web ci

# 3. 运行全量本地验证门禁（与 AGENTS.md / CI 一致）
python3 scripts/check_repo_hygiene.py --all
python3 scripts/check_repo_structure.py --all
python3 scripts/verify_m1_edge.py && python3 scripts/verify_m2_stack.py
python3 scripts/verify_k8s_manifests.py
go -C server test -race ./... && go -C server vet ./...
npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build
```

## 文档与安全治理

- 文档总索引：[`docs/README.md`](docs/README.md)
- 系统需求与设计：[`docs/specs/2026-12-02-harbor-requirements.md`](docs/specs/2026-12-02-harbor-requirements.md)、[`docs/specs/2026-12-02-harbor-design.md`](docs/specs/2026-12-02-harbor-design.md)
- 架构决策记录：[`docs/adr/README.md`](docs/adr/README.md)（含 [`ADR-0004`](docs/adr/0004-public-repository-and-license.md) 公开与许可决策）
- 部署与运维手册：[`docs/runbooks/2026-12-02-m2-deployment-runbook.md`](docs/runbooks/2026-12-02-m2-deployment-runbook.md)、[`docs/runbooks/2026-12-06-mcp-ops-runbook.md`](docs/runbooks/2026-12-06-mcp-ops-runbook.md)
- 安全审计与布防调研：[`docs/reports/2026-12-04-harbor-security-audit.md`](docs/reports/2026-12-04-harbor-security-audit.md)、[`docs/reports/2026-12-06-harbor-security-defense-research.md`](docs/reports/2026-12-06-harbor-security-defense-research.md)
- 贡献与行为准则：[`CONTRIBUTING.md`](CONTRIBUTING.md)、[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md)、[`AGENTS.md`](AGENTS.md)
- 漏洞私密上报：[`SECURITY.md`](SECURITY.md)（[GitHub Private Vulnerability Reporting](https://github.com/ROM4n2/harbor/security/advisories/new)）

## 许可与媒体权利声明

- **源代码与技术文档**：采用 [Apache License 2.0](LICENSE) 开源。
- **保留权利的个人资产（All Rights Reserved）**：[`web/public/plates/*.webp`](web/src/assets/PROVENANCE.md) 中的 5 张建筑摄影底板，以及 `web/src/data/` 下的个人简历与作品集文案**不适用** Apache-2.0，版权所有者保留全部权利；派生部署请替换为自有素材（详见 [`NOTICE`](NOTICE)）。
- **第三方自托管字体**：`web/src/assets/fonts/` 下的 Barlow Condensed 与 JetBrains Mono 遵循 **SIL Open Font License 1.1**（详见 [`NOTICE`](NOTICE) 与 [`web/src/assets/PROVENANCE.md`](web/src/assets/PROVENANCE.md)）。

## 协作边界

- 服务器、DNS、证书、数据库等一切执行操作由仓库主人本人完成；本仓库不包含自动远程部署。
- 本仓库严禁存放密码、私钥、TLS 证书、Clash 订阅文件或真实服务器凭据。
