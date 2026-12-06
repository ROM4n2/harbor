# ADR-0004：仓库公开与 Apache-2.0 许可

- **状态**：accepted
- **日期**：2026-12-06
- **决策者**：仓库主人
- **相关**：[安全布防调研报告](../reports/2026-12-06-harbor-security-defense-research.md) §10、[ADR-0003](0003-harbor-wave1-co-creation-and-platform.md)

## 背景

Harbor 仓库当前为私有（`github.com/ROM4n2/harbor`，匿名访问 404）。私有仓下 GitHub 的 CodeQL 代码扫描、Secret Scanning（含 push protection）、Dependency Review、Artifact Attestations、Private Vulnerability Reporting 均需 GHAS / Enterprise Cloud 付费；本项目为个人站点，无此预算。

同时项目定位包含"求职工程背书"与社区可见度：仓库内的 ADR、安全审计报告、事故复盘、门禁脚本与实施规格，本身就是可验证的工程叙事。

## 决策

1. **仓库转为公开**（GitHub public）。
2. **许可证采用 Apache-2.0**（附 `LICENSE` 全文；如含第三方声明另附 `NOTICE`）。
3. 公开前必须通过**翻面前置门**（F1–F5，见下），任何一项未通过不得点 Public。

### 前置门（缺一不可）

| # | 项 | 验收 |
|---|---|---|
| F1 | 全历史密钥扫描（gitleaks `--log-opts=--all` + trufflehog `--only-verified`） | 零命中，或命中项已轮换并记录豁免 |
| F2 | 历史出现过的口令/私钥全部轮换 | 轮换回执入 runbook |
| F3 | 提交身份改用 GitHub noreply；历史重写裁决 | 新提交使用 GitHub noreply；仓库主人于 2026-12-06 裁决保留既有历史提交与作者邮箱，不执行 `git filter-repo` 重写（豁免原“无个人邮箱”条款） |
| F4 | `LICENSE` + `NOTICE` + `SECURITY.md`（含私密漏洞上报入口与时限） | 文件入库，门禁通过 |
| F5 | 媒体资产（`web/public/plates/*.webp`）与个人文案（`web/src/data/`）的授权意图 | 已书面确认：代码 Apache-2.0，底板图片与个人文案保留所有权利（All Rights Reserved），自托管字体保留 SIL OFL 1.1（见 `NOTICE`） |

## 备选方案（已否决）

- **保持私有 + 付费 GHAS**：安全能力完整但持续付费，且与"作品集可见度"目标冲突。
- **主仓公开 + 另建私有运维 sidcar 仓**：隔离更彻底，但当前真实凭据本就不入任何 git 仓库（`.env`、`vps-inventory.local.md`、`.dfs/` 均已忽略），另建仓库只增加维护面而无实际收益。
- **公开但不用标准许可证（保留所有权利）**：法律上可行，但会让社区/招聘方无法判断可用性，削弱公开的意义。

## 后果

**正面**
- 解锁免费安全能力：CodeQL（Go/JS-TS/Actions）、Secret Scanning + push protection、Dependency Review、Artifact Attestations（SLSA L2）、Private Vulnerability Reporting、Actions 分钟数无限。
- 安全基线可对外复核；漏洞可通过私密渠道上报而非公开披露。
- 作品集与社区可见度提升。

**负面 / 代价（须承认）**
- **不可逆**：代码、历史与配置一旦公开，fork 与缓存无法撤回。
- **失去"不可见性"这层非控制性屏障**：攻击者可读到精确的 Nginx/Compose/限流/角色设计；缓解是"密钥不落仓库 + 纵深防御"，而非隐藏。
- **提交历史中的作者邮箱会公开**（当前 `beianderen@gmail.com`）：仓库主人于 2026-12-06 裁决保留既有历史而不运行 `git filter-repo` 重写，后续新提交改用 GitHub noreply 邮箱。
- **新增治理负担**：Issue/PR/漏洞报告需要响应；`.github/workflows/**` 需 CODEOWNERS 与分支保护，否则外部 PR 可改 CI。
- Apache-2.0 允许商业使用与再分发（含专利授权），与"禁止商用"诉求不兼容；本项目接受。

## 跟进

1. 按报告 §5 的 P0 清单执行前置门与翻面（见 `docs/reports/2026-12-06-harbor-security-defense-research.md`）。
2. 翻面后 24 小时内开启 CodeQL / Secret Scanning / PVR / Dependabot / 分支保护，并核对实际生效状态。
3. 若后续需要限制商用，只能通过商标与品牌（非代码许可）实现，另立 ADR。
