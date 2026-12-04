# Harbor M2.5 UI 设计稿与视觉实现蓝图（2026-12-03）

> **状态**：待仓库主人评审批准（M3 HITL 审批门禁；批准后进入 M4 视觉代码落地）
> **锁定视觉世界**：`clay-ceramics-fracture-glaze-river-shelf`（**窑棚钴蓝流釉 · Cobalt Glaze River**，经 Impeccable 流程由用户直接选定，种子引索 `seed:de4d6261e39f6186`）
> **上游真相源**：[`PRODUCT.md`](../../../PRODUCT.md)、[`DESIGN.md`](../../../DESIGN.md)、[`docs/adr/0002-harbor-post-m2-evolution.md`](../../adr/0002-harbor-post-m2-evolution.md)
> **项目技能挂载**：[`.agents/skills/harbor-ui-design/SKILL.md`](../../../.agents/skills/harbor-ui-design/SKILL.md)

---

## 1. 视觉方向与核心隐喻（The Cobalt Kiln Shelf）

Harbor 彻底告别旧版 `slate-950` + `sky-400` 暗黑开发站模板以及常见圆角方框卡片墙，建立统一而克制的 **蓝白素陶窑棚（Cobalt Glaze River）** 视觉世界：

- **材质基调**：以白垩素陶窑板（`#F2F1EC`）为底，以高温窑变钴蓝（`#1E3FAE`）与深琉璃蓝（`#0B1E4D`）取代纯黑 `#000000`，次级说明与输入框描边采用经过 WCAG AA 校验的窑石蓝灰（`Kiln Slate #4A5D82`），让全站从字标、标尺到按钮均源于同一支蓝白釉料体系。
- **有机与秩序的张力**：用高工艺有机钴蓝流釉视觉焦点（高保真光栅釉面图版或精细釉流主视觉，严禁使用廉价锯齿 CSS 波浪或 `feTurbulence` 噪点）打破死板矩形感；同时用严整的等宽窑录坐标（`443 SNI`、`P99 < 3ms`、`2C4G`、`STATIC / LIVE`）保持资深工程师的精确克制。
- **单滴克制与无侧边条铁律**：标志性的单滴流釉收尾细节每屏至多出现一次（品牌横线或主行动状态）；所有圆角卡片均采用全周等宽细边框（`1px solid`）+ 顶部窑签，**严禁**在圆角卡片单侧加粗竖条（遵守 Impeccable `side-tab` 禁令），亦**严禁**在标题上方堆叠装饰性 eyebrow/kicker 小字。

---

## 2. 色彩系统与 Tailwind v4 `@theme` 契约

所有颜色均严格取样自 Impeccable 官方 Quality Bar 参考板并完成 WCAG 2.1 对比度机械校验，M4 将在 `web/src/styles/index.css` 中通过 Tailwind CSS v4 `@theme` 单点声明（并同步定制 `::selection`、`caret-color`、`:focus-visible` 与 `text-underline-offset`）：

| 语义 Token | CSS 变量 | 色值 | 职责与 WCAG 2.1 对比度 |
|---|---|---|---|
| **Shelf（窑板底面）** | `--color-shelf` | `#F2F1EC` | 全站默认背景画布 |
| **Ceramic Paper（素陶展纸）** | `--color-ceramic-paper` | `#FAF9F6` | 标本卡片底面、弹窗面、`art.` 作品中性无偏色卡纸 |
| **Ash（窑灰）** | `--color-ash` | `#D8D5CE` | 静态分隔线、表格线、非交互容器细框 |
| **Grog（熟料灰）** | `--color-grog` | `#A7A39A` | 仅限装饰性陶粒点缀与非交互淡线，**严禁**用于可读文字、占位符或输入框边框 |
| **Kiln Slate（窑石蓝灰）** | `--color-kiln-slate` | `#4A5D82` | 次要说明文字、输入框占位符与默认描边（在 `#F2F1EC` 上 `5.84:1`，在 `#FAF9F6` 上 `6.27:1`，通过 AA） |
| **Cobalt Run（流釉钴蓝）** | `--color-cobalt-run` | `#1E3FAE` | 大标题字墨、主按钮填充、激活全周边框、签名下划线（在 `#F2F1EC` 上 `7.81:1`，反白 `8.39:1`） |
| **Thin Flow（浅釉蓝）** | `--color-thin-flow` | `#8EA6DD` | 重点标本静止边框、顶部导览细线、浅釉装饰线 |
| **Glassy Sapphire（琉璃深蓝）** | `--color-glassy-sapphire` | `#0B1E4D` | 正文主文字、弹窗标题、主按钮按下态（在 `#F2F1EC` 上 `14.21:1`，在 `#FAF9F6` 上 `15.26:1`，AAA） |
| **Drip Ghost（淡釉印蓝）** | `--color-drip-ghost` | `#D7E3F5` | 激活 Tab 底色、次按钮悬停/激活底色、标本批次标签底色（配 `#0B1E4D` `12.39:1`） |
| **Oxide Alert / Border / Bg（氧化红警）** | `--color-oxide-alert` / `--color-oxide-border` / `--color-oxide-alert-bg` | `#9F1239` / `#C8234E` / `#FFF1F2` | 仅限真实错误告警（`art.` 503 重试、`space.` 429/413 错误）与删除控件（文字 `7.30:1`、边框 `5.02:1`） |

---

## 3. 排版字阶与中英混排规范

- **Display 展示体**：`"Barlow Condensed", "Oswald", "Noto Sans SC", "PingFang SC", sans-serif` — M4 将通过 `.agents/skills/impeccable/scripts/impeccable font-fetch` 自托管 `Barlow Condensed` 与 `JetBrains Mono` 字体，杜绝退回系统默认展示体；中文主标题使用 `700` 字重紧致行高（`1.06`），设色 `Cobalt Run (#1E3FAE)`。
- **Body 正文体**：`"Noto Sans SC", "PingFang SC", "Hiragino Sans GB", system-ui, sans-serif` — 正文 `15px`（`0.9375rem`）、行高 `1.72`、单行宽度上限 `65ch`，设色 `Glassy Sapphire (#0B1E4D)`。
- **Mono 窑录坐标体**：`"JetBrains Mono", "IBM Plex Mono", ui-monospace, monospace`（强制 `font-variant-numeric: tabular-nums`）— 用于路由坐标（`/cv`、`art.`）、项目指标（`P99 < 3ms`、`-60%`）、文件体积、年份与审计日志时间戳。

---

## 4. 空间节律、圆角、层次与动效克制

- **8px 基础节律**：组件内边距 `16px / 20px / 24px`，区块间距 `32px / 56px`；标题上方留白始终大于下方留白。
- **与 Tailwind v4 对齐的圆角标尺**：`rounded-sm` = `4px`（窑签/状态徽章）、`rounded-md` = `6px`（按钮、输入框、Tab、标本卡片）、`rounded-lg` = `8px`（弹窗面板）、`rounded-pill` = `9999px`（分类筛选控制），彻底摒弃浮夸 `24px` 泡沫卡片。
- **默认扁平（Flat-By-Default）**：静止卡片零模糊阴影，靠 `#F2F1EC -> #FAF9F6` 材质明度差、全周 `1px` 细框（`#D8D5CE` / `#8EA6DD` -> 悬停 `#1E3FAE`）与 `#D7E3F5` 淡釉窑签建立清晰层次；仅 Radix `Dialog` 弹层使用冷琉璃遮罩 `rgba(11, 30, 77, 0.52)` 与克制悬浮投影。
- **动效约束**：状态过渡统一 `150ms cubic-bezier(0.2, 0, 0, 1)`，仅作用于 `color` / `background-color` / `border-color` / `transform`；全局声明 `@media (prefers-reduced-motion: reduce)` 将一切位移与过渡归零为即时切换。

---

## 5. 四大页面蓝图与隔离契约

### 5.1 Apex `/` — Harbor 港湾统一门户（Mode: Persuade）
- **首屏架构**：
  1. **顶部坐标栏**：半透明 `#F2F1EC` 底 + `1px solid #8EA6DD` 底线，左侧 `HARBOR · 港湾`（带单滴钴蓝收尾标线）与 `my小宇.world`，右侧直达 `/cv` 与 `art.`。
  2. **主体首屏**：左侧大尺度 Cobalt Run 定位标题（无冗余 eyebrow 小字）+ 精炼说明 + 主行动按钮（`进入求职简历 / CV` `#1E3FAE` 实心）与次行动按钮（`访问 art. 公开画廊` 描边）；右侧为窑录式实时规格摘要框（`443 SNI` / `STATIC /CV` / `LIVE WEBP ART.`）与有机钴蓝流釉主视觉图版（M4 落地高工艺陶瓷流釉光栅图版，严禁粗糙 SVG 涂鸦）。
  3. **首屏下方双域标本行**：非对称排布两块素陶标本带（主带 `工程师简历与架构复盘 /cv`，次带 `Harbor Studio 公开画廊 art.`），清晰交代静态零故障与实时 WebP 两大边界。
- **硬边界**：纯静态构建，零后端 API 请求；不暴露任何 `space.` 私有入口。

### 5.2 Apex `/cv` — 工程师求职简历与架构复盘（Mode: Read + Persuade）
- **职业纯净铁律（100% Career-Pure）**：页面内**严禁**出现指向 `space.` 的任何 `<a>` 链接，严禁出现「私密草稿」「旅行青蛙」「`_private_media`」等字样；零运行时后端/DB/Redis 依赖。
- **布局蓝图**：
  1. **简洁顶栏**：品牌名链接回 `/`，右侧仅保留页内锚点（`核心项目`、`技术栈`、`联系方式`）。
  2. **定位与指标摘要区**：左栏展示 `profile.headline`、`profile.summary` 与目标岗位窑签；右栏以窑录统计卡呈列三组高频工程坐标（`Nginx 443 SNI`、`Go + PG + Redis`、`静态零后端依赖`）。
  3. **核心工程项目区**：采用主次分明的非对称素陶标本布局——旗舰项目（Harbor 平台）占更宽视觉权重，其余项目并列排布；每张标本卡使用全周 `1px` 细框配顶部等宽角色/周期与 `#D7E3F5` 状态窑签（无单侧竖条），底部 1 键触发无障碍 Radix `ProjectModal`（`role="dialog"`）查看完整系统架构、工程难点与量化指标。
  4. **技术能力矩阵与联系条**：三栏清朗素陶规格表 + 底部联系条（当前占位链接 `github.com/harbor-owner` 将在 M4 交付前由仓库主人提供真实链接替换，绝不伪造）。

### 5.3 `art.` — Harbor Studio 公开设计作品集（Mode: Experience）
- **零假数据铁律（Zero-Mock-Fallback）**：100% 消费 `/api/v1/public/artworks`（TanStack Query），严禁任何情况下回退静态占位图。
- **中性卡纸保真法则**：外围画布保持 `#F2F1EC` 素陶底面，所有作品卡片与 `ArtworkLightbox`（Radix `Dialog`）内部图像区统一使用无色偏 `#FAF9F6` 中性卡纸与 `#D8D5CE` 细框，确保蓝白品牌色调绝不干扰伴侣设计稿与插画的真实色彩。
- **四态显性设计**：
  1. **加载态**：素陶骨架占位条与「正在从服务端加载公开作品…」提示。
  2. **真实空态（`200 []`）**：诚实的未施釉窑架卡片提示「暂无公开作品，敬请期待」（无红框告警）。
  3. **可重试错误态（`503` / 网络失败）**：`role="alert"` 氧化红边框告警条（`#FFF1F2` + `#C8234E` 边框 + `#9F1239` 文字），展示可读中文错误并附 `#1E3FAE` `重新加载` 按钮。
  4. **作品陈列态**：紧凑分类筛选条（激活态为 `#D7E3F5` Drip Ghost 底 + `#1E3FAE` 全周细框，若刷新后原分类消失自动回退 `全部`）+ 呼吸感 `1/2/3` 列作品展墙 + 点击进入无障碍 `ArtworkLightbox`。

### 5.4 `space.` — 伴侣共创工作台（Mode: Operate）
- **零门槛非技术交互体验**：参照 *Kiln Log* 参考图明朗克制的实验室工作台节奏，全程使用直观中文指引与宽裕点击热区：
  1. **白名单登录页（`LoginPanel`）**：居中素陶卡片，顶部标注「白名单私有入口」，无任何注册/申请入口；触发 `429` 时以氧化红告警条展示精确 `Retry-After` 倒计时并禁用提交按钮。
  2. **工作台顶栏与 Radix `Tabs`**：显示当前用户与角色，使用 Owned Radix `Tabs`（`创作与管理`；仅 `owner` 可见 `审计日志`）配合 `#D7E3F5` 激活态，以及 `退出登录` / `全端下线`（退出或 `401` 失效时彻底清空私有 TanStack Query 缓存并复位至 `studio` 标签页）。
  3. **三步上传发布区（`PublishArtworkForm`）**：以 `01 · 选择设计图片`（`#4A5D82` 虚线拖拽区，按 `/api/v1/meta/limits` 校验）-> `02 · 填写作品信息` -> `03 · 选择可见性与签发`（`仅两人私密可见` / `公开到 art.`）清晰分层；请求失败（`413` / `503`）时保留已填内容供直接重试。
  4. **作品管理架与审计表**：展示 `全部 / 公开 / 私密` 绝对统计与筛选按钮；每张 `ArtworkEditorCard` 支持预览、可见性切换、行内编辑与删除；`owner` 在 `审计日志` 标签页以等宽表格浏览操作记录并支持手动刷新。

---

## 6. M4 实施边界与待确认项

- **M4 改动范围**：严格锁定在 `web/src/styles/index.css`、`web/src/shared/ui/*`、`web/src/features/*`、`web/src/apps/*`、`web/src/data/{profile,projects}.ts` 及前端测试文件（零 Go 后端 API 改动）。
- **待您审批确认的两件事（批准后即可启动 M4）**：
  1. 确认本蓝图（蓝白窑棚流釉方向、四端布局与色彩/排版/隔离契约）是否满意或需要局部微调；
  2. （可选）提供希望写入 `/cv` 的真实 GitHub 链接、联系信息与项目量化数据，以及 `art.` 伴侣简介文案；若暂不提供，M4 将保留现有标注草稿并先完成全套蓝白窑棚视觉落地与 `impeccable detect` 验收。
