# Harbor 文档索引

本目录按主题分层；过时或被取代的文档进各自子目录的 `archive/`，不在本层设统一归档目录。所有文件名带日期（`*-YYYY-MM-DD.md`），一文档一主题。

## 需求与规格（`specs/`）

| 文档 | 主题 | 状态 |
|---|---|---|
| [`2026-12-02-harbor-requirements.md`](specs/2026-12-02-harbor-requirements.md) | 用户原话、点选倾向与事实交接（真相源） | 生效 |
| [`2026-12-02-harbor-design.md`](specs/2026-12-02-harbor-design.md) | 系统总体设计规格书 | APPROVED |
| [`2026-12-03-harbor-redesign-spec.md`](specs/2026-12-03-harbor-redesign-spec.md) | 全站建筑底图 0px 视觉重构施工规格 | 生效（12-04 已按此上线） |
| [长安寄灯 · M4](specs/changan-lanterns-2026-12-20.md) | 双人夜游、纸景分层、章节扩展与存档兼容 | 单章已实现，待真实存储验收，未部署 |
| [三城游记 · 多章节扩展](specs/multi-chapter-game-2027-01-02.md) | 长安/港湾/山城三城循环、迁移 `000003`、风物志与跨城回响 | 三章已实现，分支待审，未部署 |
| [`2026-12-06-harbor-wave1-design.md`](specs/2026-12-06-harbor-wave1-design.md) | Wave 1 安全/代码/工作室收口、k8s 演练与只读 MCP 五泳道设计规格 | APPROVED |

<details>
<summary>归档（specs/archive/）</summary>

| 文档 | 归档理由 |
|---|---|
| [`2026-12-03-harbor-ui-design-draft.md`](specs/archive/2026-12-03-harbor-ui-design-draft.md) | 钴蓝流釉 UI 草稿，未获批准；视觉方案已被重构规格与 12-04 上线实现取代 |

</details>

## 架构决策（`adr/`）

| 文档 | 主题 | 状态 |
|---|---|---|
| [`0001-harbor-architecture.md`](adr/0001-harbor-architecture.md) | 总体架构、端口复用、技术栈与单机/k8s 边界 | accepted（由 ADR-0002 修订） |
| [`0002-harbor-post-m2-evolution.md`](adr/0002-harbor-post-m2-evolution.md) | 后 M2 演进、前端分层、实时选型、轻量生产化与 MCP 边界 | accepted |
| [`0003-harbor-wave1-co-creation-and-platform.md`](adr/0003-harbor-wave1-co-creation-and-platform.md) | Wave 1 五泳道并行边界、`space.` 共创权限豁免与只读 MCP 形态 | accepted |
| [`0004-public-repository-and-license.md`](adr/0004-public-repository-and-license.md) | 仓库公开、Apache-2.0 许可与翻面前置门 | accepted |

索引见 [`adr/README.md`](adr/README.md)。

## 部署与运维（`runbooks/`）

| 文档 | 主题 |
|---|---|
| [`2026-12-02-m2-deployment-runbook.md`](runbooks/2026-12-02-m2-deployment-runbook.md) | M2 全栈部署与验收 |
| [`2026-12-03-m2-5-ops-runbook.md`](runbooks/2026-12-03-m2-5-ops-runbook.md) | M2.5 轻量生产化运维（备份/恢复演练/拨测/fail2ban） |
| [`2026-12-04-harbor-redesign-deploy-runbook.md`](runbooks/2026-12-04-harbor-redesign-deploy-runbook.md) | 视觉重构与前端上线（最新部署记录） |
| [`2026-12-04-p2-hardening-rollout-runbook.md`](runbooks/2026-12-04-p2-hardening-rollout-runbook.md) | P2 安全加固上线（非 root 容器、DB TLS、口令轮换） |
| [`2026-12-06-k8s-drill-runbook.md`](runbooks/2026-12-06-k8s-drill-runbook.md) | M4 云原生 `deploy/k8s/` 本地 `kind` 与 VPS2 演练手册 |
| [`2026-12-06-mcp-ops-runbook.md`](runbooks/2026-12-06-mcp-ops-runbook.md) | M5 零常驻只读运维 MCP（`harbor-mcp`）与 PostgreSQL `harbor_ro` 部署手册 |

<details>
<summary>归档（runbooks/archive/）</summary>

| 文档 | 归档理由 |
|---|---|
| [`2026-12-02-m1-deployment-runbook.md`](runbooks/archive/2026-12-02-m1-deployment-runbook.md) | M1 部署与回滚手册；里程碑已完成，仍为 `verify_m1_edge.py` 门禁依据 |
| [`2026-12-02-m1-deployment-audit.md`](runbooks/archive/2026-12-02-m1-deployment-audit.md) | M1 一次性实状核实与勘误；后续手册仅引用其 `setsid`/Clash `DIRECT` 注意事项 |

</details>

## 审计与报告（`reports/`）

| 文档 | 主题 | 状态 |
|---|---|---|
| [`2026-12-04-harbor-security-audit.md`](reports/2026-12-04-harbor-security-audit.md) | 前后端全栈安全审计（18 项发现） | 已全部闭环：P1 修复于 #6，P2 修复于 #7，P3 #15–#18 已于 2026-12-06 代码复核确认闭环 |
| [`2026-12-04-p2-hardening-incident-review.md`](reports/2026-12-04-p2-hardening-incident-review.md) | P2 加固上线中断事故复盘（5 个运行时前提阻塞） | 已闭环：镜像 smoke + 宿主前置体检已落地 |
| [`2026-12-06-harbor-security-defense-research.md`](reports/2026-12-06-harbor-security-defense-research.md) | 开发→运维全链路分层布防调研（21 项采纳 / 6 项试用 / 13 项暂缓） | 已裁决：公开+Apache-2.0（ADR-0004），全量采纳 P0+P1+P2 |
