# Harbor · 港湾

个人多用途站点平台（Monorepo）。域名：`xn--my-qc1d4t.world`（输入习惯写作 `my小宇.world`）。

状态：**M1 实施阶段**——静态求职门面、伴侣公开作品集首版、Nginx 443 SNI 分流与 Docker Compose 生产模板。

- 需求陈述与交接：[`docs/2026-12-02-harbor-requirements.md`](docs/2026-12-02-harbor-requirements.md)
- 系统设计规格书：[`docs/specs/2026-12-02-harbor-design.md`](docs/specs/2026-12-02-harbor-design.md)
- 架构决策记录：[`docs/adr/0001-harbor-architecture.md`](docs/adr/0001-harbor-architecture.md)
- 仓库规则：[`AGENTS.md`](AGENTS.md)

## 决策表（ADR-0001）

| 维度 | 选定方案 | 演进与边界 |
|---|---|---|
| 入口与 443 共存 | 多子域隔离（主域 / `art.` / `space.`）+ Nginx `stream` 443 SNI 分流 | 与现有 `anytls` 共享 443；M1 交付主域与 `art.` |
| 前端技术栈 | React + TypeScript + Vite + Tailwind CSS（MPA 多入口） | M1 纯静态直出；M2 扩展 `space.html` |
| 后端技术栈 | Go + Gin + `pgx/v5` + `sqlc` + `go-redis` + PostgreSQL + Redis | M2 引入；白名单单用户与防爆破限流 |
| 编排与云原生 | VPS1 生产使用 Docker Compose；本地 `kind` + VPS2 演练 k8s | M1 落地 Compose；M3 落地 `deploy/k8s/` |
| 媒体与仓库形态 | 本地持久化卷 + 自动 WebP + `X-Accel-Redirect`；单仓 Monorepo | M2 落地上传管线与异地备份；M4 同底座游戏 |

## 目录

```text
docs/     需求、设计规格书 (specs/)、架构决策 (adr/) 与运维记录
web/      React + TS + Vite + Tailwind 前端（MPA 多子域入口）
deploy/   Nginx stream/http 模板、Docker Compose 编排与 .env.example
scripts/  仓库门禁脚本（hygiene / structure）与边缘校验脚本
server/   Go + Gin + sqlc + pgx 后端（M2 引入）
```

## 协作边界

- 服务器、DNS、证书、数据库等一切执行操作由仓库主人本人完成；
- 本仓库严禁存放密码、私钥、TLS 证书、Clash 订阅文件或服务器凭据。
