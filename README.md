# Harbor · 港湾

个人多用途站点平台（Monorepo）。域名：`xn--my-qc1d4t.world`（输入习惯写作 `my小宇.world`）。

状态：**M2 已实现**——静态求职门面（主域）、公开设计作品集（`art.` 动态接入 + 静态回退）、伴侣共创工作台（`space.` 白名单登录、三步 WebP 上传与公开/私密分区）、Go + PostgreSQL + Redis 后端与 Nginx `X-Accel-Redirect` 全栈编排。

- 需求陈述与交接：[`docs/2026-12-02-harbor-requirements.md`](docs/2026-12-02-harbor-requirements.md)
- 系统设计规格书：[`docs/specs/2026-12-02-harbor-design.md`](docs/specs/2026-12-02-harbor-design.md)
- 架构决策记录：[`docs/adr/0001-harbor-architecture.md`](docs/adr/0001-harbor-architecture.md)
- M2 部署与验收手册：[`docs/2026-12-02-m2-deployment-runbook.md`](docs/2026-12-02-m2-deployment-runbook.md)
- 仓库规则：[`AGENTS.md`](AGENTS.md)

## 决策表（ADR-0001）

| 维度 | 选定方案 | 演进与边界 |
|---|---|---|
| 入口与 443 共存 | 多子域隔离（主域 / `art.` / `space.`）+ Nginx `stream` 443 SNI 分流 | 与现有代理共享 443；`art.` 消费 `/api/v1/public/`，`space.` 反代 `/api/` 与 `internal;` 私密媒体 |
| 前端技术栈 | React + TypeScript + Vite + Tailwind CSS（MPA 多入口） | 构建产出 `index.html`、`art.html`、`space.html` 纯静态资源 |
| 后端技术栈 | Go + Gin + `pgx/v5` + `sqlc` + `go-redis` + PostgreSQL + Redis | 白名单 `argon2id` 登录、Redis 滑动窗口防爆破限流、单端/全端会话吊销 |
| 编排与云原生 | VPS1 生产使用 Docker Compose；本地 `kind` + VPS2 演练 k8s | `harbor-web` (`host`) + `harbor-api` (`127.0.0.1` 回环) + 内网 `postgres`/`redis` |
| 媒体与仓库形态 | 本地持久化卷 + 零 CGO WebP 转码/缩略图 + `X-Accel-Redirect` + 定时备份 | 预留 `MediaStore` 抽象迁 R2/OSS；M4 同底座扩展旅行青蛙游戏 |

## 目录

```text
docs/     需求、设计规格书 (specs/)、架构决策 (adr/) 与部署运维手册
web/      React + TS + Vite + Tailwind 前端（MPA 多子域入口）
server/   Go + Gin + sqlc + pgx + go-redis 后端与 SQL 迁移
deploy/   Nginx stream/http 模板、Dockerfile.web/api、Docker Compose 与 .env.example
scripts/  仓库门禁脚本（hygiene / structure）、边缘/全栈校验与备份恢复脚本
```

## 协作边界

- 服务器、DNS、证书、数据库等一切执行操作由仓库主人本人完成；
- 本仓库严禁存放密码、私钥、TLS 证书、Clash 订阅文件或服务器凭据。
