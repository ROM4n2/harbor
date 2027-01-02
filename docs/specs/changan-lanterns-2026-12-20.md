# 长安寄灯 · M4

入口：space 工作台登录后进入「长安寄灯」或直接访问同域 `/game`。主域、简历、公开展馆不提供游戏入口。参考 [M4](2026-12-02-harbor-design.md) 和 [ADR-0002](../adr/0002-harbor-post-m2-evolution.md)。

当前只提供长安一章。桌面支持封面开合；小屏保持跨页展开，暂不提供合书按钮。章节标识 `changan` 仅用于展示，不是服务端参数。第二章及跨章节图鉴尚未上线。

> **后续演进**：三城扩展（`changan` / `harbor` / `chongqing`、迁移 `000003`、风物志与跨城回响）见 [三城游记 · 多章节双人纸景游戏](multi-chapter-game-2027-01-02.md)；原单章 `changan.ts` 与 `NightStage.tsx` 已重构为 `chapters/`、`registry.ts` 与 `ChapterStage.tsx`。

## 两个人怎么玩

1. 各自挑月白、锦鲤或牡丹灯。点选只是试色，确认后本程不能更换。第一人无需在线等候，另一人点灯就出发。
2. 纸兔飞过长安，90 秒后带信回来。两人可以按同一条灯谜在飞檐楼、月轮和大雁塔中找星；可接力，也可一人找齐。答错不扣星，三颗星给本次明信片加盖金印。不参加也能收信。
3. 任意一人拆信，双方图鉴同步入册。两灯可同色、不计次序，共六幅；重复组合保存最近一次收信时间、累计次数和最佳星数。离线期间也会归来，不自动跳过拆信。

## 边界与状态

- 仅允许恰好一名活跃 owner 和一名活跃 partner。现有 Redis 会话、同源写保护及请求日志中间件不变。新会话携带仅服务端可见的凭据绑定，游戏事务复核白名单与该绑定；升级前的旧会话或改密后需重新登录。其他入口不使用该新增绑定。
- 存档主键是两个账号的 UUID；换人不继承，原组合恢复后可重访。未配置双人或多于两人一律拒绝。10 张通用景物、灯与纸兔 WebP 随仓库构建；涉隐私的 `travelers.svg`、6 张明信片 WebP 与 `stories.json` 不入库，存放在 `/var/lib/harbor/media/private/game/changan/`（随 `harbor-media` 卷备份）。
- `GET /api/v1/game/assets/:id` 使用固定白名单映射，复核活跃双人、凭据绑定及对应明信片是否已解锁，经 Nginx 内部 `/_private_media/game/changan/` 下发并强制 `Cache-Control: private, no-store`、`X-Content-Type-Options: nosniff`（SVG 另附 `Content-Security-Policy: default-src 'none'`）。`GET/POST /api/v1/game` 仅对已解锁的 `album` 记录附带 `stories.json` 中的 `title`/`body`，未配置私密包时前端回退到通用占位文案与剪影。
- `GET /api/v1/game` 读取，`POST /api/v1/game` 携带当前 round 和 action。light 带 light=moon|fish|flower；seek 带 step（当前星数）、spot=hall|moon|tower；collect 不带额外参数。均返回本人视角的 mine、other、round、phase、serverTime、stars、album，旅途中带 departedAt、returnsAt 和未完成的 clue。
- ready → waiting → traveling → returned → 下一程 ready。游戏动作走 PostgreSQL 事务，首次写入以主键去重，锁定本对状态行后取服务端 UTC 时间，过期判断采用左闭右开区间。拆信同事务写入唯一的回合事件并推进轮号。刷新不触发归档。前端用服务端时间样本和单调时钟插值，聚焦及前台短轮询校准，不使用服务进程计数、后台任务或持久连接。
- 无登录或旧凭据 401，非本对 403，输入非法 400，过期/重复 409，谜底不符 422。失败显示错误，不伪造存档。
- 纸景、人物和交互按钮共用 ViewportStage 与 geometry-manifest 的分区。SVG 放置透明 WebP 纸片和手绘角色，Canvas 2D 只绘制粒子、烟花。减少动态时关闭粒子与位移动画，保留静态纸景、计时和键盘可选星标。

## 纸景与后续章节

- 本章由 ChanganSpread 组织纸面与远、中、近景。每件独立立牌记录底部折线位置和尺寸，同一轮廓向纸面投影，底边保留折脚。合起从前向后，展开从后向前；这是单跨页的视觉开合，不是物理折纸求解器。封面开关只改变本地呈现，不暂停旅程。

### 修改入口

| 要改什么 | 位置 | 必须保持 |
|---|---|---|
| 标题、书封、灯名、色彩、地标与兜底卡片 | [chapters/changan.ts](../../web/src/features/game/chapters/changan.ts) | 仅存通用兜底标题、文案与 `/api/v1/game/assets/:id` 路径；真实明信片文案与成画置于私密目录。数组顺序只决定展示位置，不能写入存档。 |
| 纸片布局、折叠与私密人物 | [ChanganSpread.tsx](../../web/src/features/game/ChanganSpread.tsx)、[Cutouts.tsx](../../web/src/features/game/Cutouts.tsx)、[Travelers.tsx](../../web/src/features/game/Travelers.tsx) | 纸片以底边定位；移动交互地标同时核对 [舞台清单](../../web/src/config/geometry-manifest.json) 的锚点和小屏可点范围。人物立牌走鉴权接口，加载失败回退通用剪影。 |
| 私密资产与文案下发 | [game_assets.go](../../server/internal/api/game_assets.go) | 固定白名单、活跃双人 + 凭据复核、明信片按解锁状态拒发；`stories.json` 在事务外读取。 |
| 时间、动作与画册 | [journey.ts](../../web/src/features/game/journey.ts)、[ChapterStage.tsx](../../web/src/features/game/ChapterStage.tsx)、[LanternGame.tsx](../../web/src/features/game/LanternGame.tsx) | 行程受服务端时间控制；纸兔动作表为三列两行，按行读取。关闭动态仍能解谜、收信。桌面字体优先本机楷体和黑体，不发外部请求。 |
| 规则、谜面与归档 | [game.go](../../server/internal/api/game.go)、[game.sql](../../server/sql/queries/game.sql) | 谜底、轮号、归来与收信由服务端判断。灯对不分先后，按账号对隔离。 |

**当前组合**：仓库内仅保留通用兜底标签与灯对映射（`moon:moon`、`fish:fish`、`flower:flower`、`fish:moon`、`flower:moon`、`fish:flower`），真实标题、正文与 6 张明信片成画由服务器私密目录 `stories.json` 及 `*.webp` 下发。图鉴容量由卡片清单推导。调整后验证三种同灯和三种异灯的正、反顺序，共九种输入。

### 第二章的接入顺序

1. **只换画面**：保留灯对、谜底和历史卡片含义。复用现有舞台、时钟和收信流程，新增纸景布局和美术，不为换肤新建表。不要覆盖长安旧卡来模拟新章节。
2. **独立故事或收藏**：先定义稳定的章节 ID。后端以新增迁移为当前回合、历史事件补齐长安归属，再按章节和灯对聚合。当前没有章节字段，不能仅在前端切换同一灯对的图片，否则以往来信也会被改写。
3. **共享回合**：建议同一账号对仍只保留一趟进行中的旅行。选章在首盏灯点亮前完成，出发至归档不能切换；服务器校验动作对应的章节、轮号和步骤。旧客户端只能操作长安，无法识别的章节明确报错。返回的章节同时决定地图、谜面、图鉴与缓存隔离。
4. **验收**：升级前已有的长安卡片、待归来和待拆信回合必须可恢复；同一灯对跨章不能串卡。用两个账号验证章节冲突、重复拆信、离线再进入、减少动态、手机热点和公开入口隔离。

## 上线前验收

由仓库主人在隔离测试环境准备 PostgreSQL 与 Redis。上线前将私密包（`travelers.svg`、6 张明信片 `.webp`、`stories.json`）上传至 `harbor-media` 卷内 `private/game/changan/`（只读、非 root 容器用户可读）。应用 000002 前备份，保持前后端版本一致。回退代码时保留表；down SQL 会删除游戏档案，不能当作无损回滚。沿用仓库集成测试环境变量，跑 `go -C server test -race -count=1 ./...`，确认 TestIntegration_RealPostgresAndRedis/game_survives_new_pool 实际执行（测试账号需可建临时 schema）。验收未登录访问 `/api/v1/game/assets/travelers` 返回 `401`、直访 `/_private_media/...` 返回 `404`、未解锁明信片返回 `403`；用两个隔离登录会话互相接力，刷新、关闭再开、重复收信，核对图鉴及主域隔离。
