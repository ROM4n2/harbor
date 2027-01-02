# 三城游记 · 多章节双人纸景游戏

本规格在 [长安寄灯 · M4](changan-lanterns-2026-12-20.md) 单章基础上扩展为三城循环：**长安（`changan`）→ 港湾（`harbor`）→ 山城（`chongqing`）→ 长安**。入口仍严格隔离在 `space.` 工作台 `/game`，遵守 [ADR-0002](../adr/0002-harbor-post-m2-evolution.md)：主域 `/`、`/cv` 与公开展馆 `art.` 不引入任何游戏入口、文案、`space.` 链接或游戏样式。

## 1. 三城架构与模块契约

三章共享同一对活跃 `owner`/`partner` 账号主键、同一套 PostgreSQL 事务状态机、Redis 会话与服务端 UTC 时钟，但在信物、地标谜题、明信片图鉴、风物志与纸景美术上完全按章节隔离。

| 章节 ID | 标题 / 场景 | 舞台清单键 | 信使与动效 | 三枚信物 (`tokens`) | 三处地标 (`places`) |
| --- | --- | --- | --- | --- | --- |
| `changan` | 长安寄灯 · 上元夜 | `space-lanterns` | 纸兔 (`leap`) | `moon` 月白灯、`fish` 锦鲤灯、`flower` 牡丹灯 | `tower` 大雁塔、`hall` 飞檐楼、`moon` 月轮 |
| `harbor` | 港湾渔火 · 退潮夜 | `space-harbor` | 纸鸥 (`glide`) | `beacon` 灯塔灯、`shell` 贝壳灯、`sail` 纸帆灯 | `lighthouse` 礁石灯塔、`pier` 栈桥木屋、`boathouse` 老船屋 |
| `chongqing` | 山城雾轨 · 江雾夜 | `space-chongqing` | 索道纸轿 (`cable`) | `tram` 索道灯、`camellia` 山茶灯、`bridge` 虹桥灯 | `cableway` 长江索道、`stilthouse` 吊脚楼、`bridge` 千厮门桥 |

- **每章 6 幅明信片（共 18 幅）**：两枚信物不计次序，按字典序 `least/greatest` 归并，服务端允许名单见 [`game_chapters.go`](../../server/internal/api/game_chapters.go)：
  - 长安：`twins`、`carps`、`bloom`、`gate`、`scent`、`tide`
  - 港湾：`harbor_twins`、`harbor_shells`、`harbor_sails`、`harbor_glint`、`harbor_home`、`harbor_wake`
  - 山城：`cq_gondolas`、`cq_camellias`、`cq_arches`、`cq_mist`、`cq_crossing`、`cq_reflection`
- **前端分层**：
  - 数据与契约：[`types.ts`](../../web/src/features/game/types.ts)、[`registry.ts`](../../web/src/features/game/registry.ts)、[`journey.ts`](../../web/src/features/game/journey.ts)（含 `chapters/{changan,harbor,chongqing}.ts`）
  - 舞台与交互：[`ChapterStage.tsx`](../../web/src/features/game/ChapterStage.tsx)、[`LanternGame.tsx`](../../web/src/features/game/LanternGame.tsx)、[`PassportDialog.tsx`](../../web/src/features/game/PassportDialog.tsx)（统一「三城游记 · 集物志」：`明信片` 18 / `风物志` 9 / `跨城回响` 3 与「三城合璧」印记）
  - 纸景与氛围：`ChanganSpread.tsx`、`HarborSpread.tsx`、`ChongqingSpread.tsx`、[`StandeeBase.tsx`](../../web/src/features/game/StandeeBase.tsx)、[`ambiance.ts`](../../web/src/features/game/ambiance.ts)、[`sound.ts`](../../web/src/features/game/sound.ts)（默认静音 Web Audio 合成音效，无外部音频资源）
  - 几何锚点：[`geometry-manifest.json`](../../web/src/config/geometry-manifest.json) 新增 `space-harbor` 与 `space-chongqing`，并在 `space-lanterns` 补充风物与回响信标锚点，全部避开 `travelers` 区域且最小间距 ≥ 0.16。
  - 原先的单章 `changan.ts` 与 `NightStage.tsx` 已由模块化章节配置与 `ChapterStage.tsx` 取代；旧长安文案与交互测试锚点均保留。

## 2. 数据库迁移 `000003` 与向后兼容

迁移脚本：[`000003_multi_chapter.up.sql`](../../server/migrations/000003_multi_chapter.up.sql) / [`000003_multi_chapter.down.sql`](../../server/migrations/000003_multi_chapter.down.sql)，对应查询见 [`game.sql`](../../server/sql/queries/game.sql)。

- **`game_states` 与 `game_events`**：新增 `chapter TEXT NOT NULL DEFAULT 'changan'`（限定 `changan|harbor|chongqing`），并把 `owner_light`/`partner_light` 的 `CHECK` 约束改为按章节校验对应信物集合；新增索引 `idx_game_events_pair_chapter (owner_id, partner_id, chapter)`。
- **风物志表 `game_keepsakes`**：主键 `(owner_id, partner_id, chapter, keepsake_id)`，外键引用 `game_states`，约束限定 9 个合法风物 ID 与归属章节，记录 `found_by_role`、`found_round`、`found_at`。
- **跨城回响表 `game_echoes`**：主键 `(owner_id, partner_id, echo_id)`，外键引用 `game_states`，约束限定 3 条有向路径与 `acknowledged_at IS NULL OR acknowledged_at >= sent_at`。
- **无损升级与回滚注意**：`000002` → `000003` 自动把既有长安存档与历史明信片归属为 `changan`；`000003.down.sql` 会**销毁** `game_echoes`、`game_keepsakes` 及 `chapter` 列，且若存在非 `changan` 信物行会因 `CHECK` 约束直接拒绝执行，回退应用代码时应保留新表。
- **旧客户端兼容性**：[`game.go`](../../server/internal/api/game.go) 在 `POST /api/v1/game` 省略 `chapter` 时按 `changan` 处理；当前回合若为 `harbor` 或 `chongqing`，旧请求一律返回 `409 game_changed`，防止误改异城回合。切换章节（`action: "chapter"`）仅在 `ready` 阶段允许，且 `collect` 始终保留当前章节。

## 3. 风物志与跨城回响

### 3.1 风物志（每章 3 件，共 9 件）

每章包含 2 件可直接拾取的自由风物和 1 件需先在本章集齐至少 1 张明信片才可解锁的里程碑风物：

| 章节 | 自由风物（可直接拾取） | 里程碑风物（需本章 ≥1 张明信片） |
| --- | --- | --- |
| `changan` | `jade_hare` 玉兔签、`silk_map` 丝路舆图 | `ink_bell` 暮鼓铜铃 |
| `harbor` | `salt_bottle` 海盐瓶、`brass_compass` 旧铜罗盘 | `tide_shell` 潮音螺 |
| `chongqing` | `tram_ticket` 旧索道票、`camellia_pin` 红山茶徽 | `rain_charm` 江雾平安符 |

- 拾取动作 `action: "keepsake"` 走 `INSERT ... ON CONFLICT DO NOTHING`（`:execrows`），并发竞争仅一笔返回 `200`，重复或未解锁返回 `409`。

### 3.2 跨城回响（三城闭环）

| 回响 ID | 方向 | 寄出条件 | 目标章共鸣彩蛋 |
| --- | --- | --- | --- |
| `changan_to_harbor` | 长安 → 港湾 | 长安 ≥1 张明信片且 ≥1 件风物 | 港湾纸景浮现长安兔灯与暖金萤火 |
| `harbor_to_chongqing` | 港湾 → 山城 | 港湾 ≥1 张明信片且 ≥1 件风物 | 山城纸景浮现折纸海鸥与海玻璃微光 |
| `chongqing_to_changan` | 山城 → 长安 | 山城 ≥1 张明信片且 ≥1 件风物 | 长安纸景增添红山茶花瓣与飘落粒子 |

- 寄出（`action: "send_echo"`）必须在 `from_chapter` 发起；共鸣（`action: "resonate"`）必须在 `to_chapter` 发起并写入 `acknowledged_at`（重复共鸣返回 `409`）。三段回响全部共鸣后，「集物志 → 跨城回响」点亮 **三城合璧** 印记。
- 所有 `GET/POST /api/v1/game` 响应始终返回 `chapter`、`album`（兼容当前章）、`albums`（固定含三章数组）、`keepsakes`、`echoes`（空数组为 `[]`，非 `null`）。前端 [`journey.ts`](../../web/src/features/game/journey.ts) 对章节、信物、明信片、风物和回响做 fail-closed 校验，同时容忍旧 mock 省略多章字段。

## 4. 资产边界与私密媒体布局

- **公开通用纸景（入库构建）**：位于 `web/src/features/game/paper/`（长安 10 张、港湾 10 张、山城 10 张），全部为透明 RGBA WebP（`VP8X+ICCP+ALPH+VP8`），单文件均 `< 200 KB`（远低于 500 KB 门禁上限）。
  - 美术规范与 3×2 动作表流程沉淀于 [`.agents/skills/harbor-game-art/SKILL.md`](../../.agents/skills/harbor-game-art/SKILL.md)。
  - 备注：山城的 `tram.webp` 与 `courier.webp` 由 `generate_image` 生成；其余 8 张山城切图（`camellia.webp`、`bridge.webp`、`cableway.webp`、`stilthouse.webp`、`bridge_arch.webp`、`hills.webp`、`stairs.webp`、`camellia_bush.webp`）为多层纹理纸切 SVG 经 2× 栅格化生成的透明 WebP，轮廓与配色协调且无色边，后续若需与 `tram`/`courier` 进一步统一手绘水彩肌理，可按 `SKILL.md` 中的提示词清单可选重绘。
- **私密包（严禁入库）**：存放在 `harbor-media` 卷内对应目录（只读、非 root 容器用户可读），由 Nginx `location /_private_media/`（`internal; alias /var/lib/harbor/media/private/;`）隔离：
  - `/var/lib/harbor/media/private/game/changan/`：`travelers.svg`、6 张明信片 `.webp`、`stories.json`
  - `/var/lib/harbor/media/private/game/harbor/`：`travelers.svg`、6 张明信片 `.webp`、`stories.json`
  - `/var/lib/harbor/media/private/game/chongqing/`：`travelers.svg`、6 张明信片 `.webp`、`stories.json`
- **鉴权路由**：[`router.go`](../../server/internal/api/router.go) 与 [`game_assets.go`](../../server/internal/api/game_assets.go) 同时保留旧路由 `GET /api/v1/game/assets/:id`（固定映射 `changan`）与新路由 `GET /api/v1/game/assets/:id/:asset`（按 `<chapter>/<id>` 校验嵌套允许名单与该章 `AlbumByChapter` 解锁状态）。响应强制 `Cache-Control: private, no-store` 与 `X-Content-Type-Options: nosniff`（SVG 附加 `Content-Security-Policy: default-src 'none'`）。`stories.json` 在数据库事务外读取，单章上限 64 KiB，未配置私密包时前端自动回退通用剪影与占位文案。

## 5. 验收清单

上线前由仓库主人在隔离环境及生产变更窗口逐项核验：

- [ ] 应用 `000003` 前完成 PostgreSQL 备份；确认旧 `changan` 存档、在途回合与历史明信片在升级后完整可读。
- [ ] 上传三章私密包至 `/var/lib/harbor/media/private/game/{changan,harbor,chongqing}/` 并确认非 root 进程可读。
- [ ] 保持前后端同批发布（避免旧前端在 `harbor`/`chongqing` 回合收到 `409`）。
- [ ] 核验权限与隔离：未登录访问 `/api/v1/game/assets/{travelers,harbor/travelers,chongqing/travelers}` 返回 `401`；直访 `/_private_media/...` 返回 `404`；未解锁他章或本章明信片返回 `403`；主域 `/`、`/cv`、`art.` 无任何游戏入口与样式泄漏。
- [ ] 双人会话实测：切换章节（仅 `ready` 阶段允许）、接力寻星、并发拾取风物（一胜一 `409`）、寄出与共鸣三段回响并点亮「三城合璧」、刷新与离线归来、声音开关（默认静音）及 `prefers-reduced-motion: reduce` 静态兜底。
- [ ] 回退预案：如需回滚代码，保留 `000003` 表结构；切勿在含 `harbor`/`chongqing` 数据时执行 `000003.down.sql`。
