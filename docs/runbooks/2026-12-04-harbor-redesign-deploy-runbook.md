# Harbor 视觉重构与 M2.5 前端上线运维手册（2026-12-04）

> 本文面向仓库主人本人在 VPS1（2C4G Ubuntu）部署 `master` 最新提交（合并 M2.5 分层架构 + 建筑底图 0px 视觉重构 + `D1` 补丁，基线合并提交 `1ad5ed0`）。
> 本次升级**未修改 `server/`（Go API）、数据库表结构、Redis 或 `deploy/nginx/` 路由模板**，生产上线**仅需重建并平滑切换 `harbor-web`**，无需重启 `harbor-api`、`harbor-postgres`、`harbor-redis`（API 与数据库零中断）。
> 所有真实凭据与公网 IP 仅保存在 VPS1 本地 `deploy/compose/.env`，严禁入库。

---

## 1. 上线前核查与镜像留底（VPS1 本机）

1. **确认本机代理客户端直连规则**：确保本机 Clash 已配置 `IP-CIDR,<VPS1_IP>/32,DIRECT`（防止重启 `harbor-web` 443 入口时 SSH 断连，详见 [M1 部署复盘](archive/2026-12-02-m1-deployment-audit.md)）。
2. **核查磁盘、容器状态并备份现网 `harbor-web` 镜像标签（用于 30 秒回滚）**：

```bash
cd /srv/harbor
df -h /var/lib/docker /var/backups
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env ps

# 记录当前回滚点提交 SHA，并将现网运行中的 harbor-web 镜像打 rollback 标签
PREV_SHA=$(git rev-parse --short HEAD)
echo "PREV_SHA=${PREV_SHA}"
WEB_IMG=$(docker inspect --format='{{.Config.Image}}' harbor-web)
docker tag "${WEB_IMG}" harbor-web:rollback-pre-redesign
```

3. **拉取最新 `master` 代码**：

```bash
git fetch origin
git checkout master
git pull --ff-only origin master
git log --oneline -5
```

> 期望回执：`HEAD` 包含 `1ad5ed0`（`feat: merge M2.5 foundation and Harbor architectural plate visual redesign`）及后续文档提交，且 `git status -sb` 工作区干净。

---

## 2. 离线构建 `harbor-web`（不影响现网 443 流量）

`Dockerfile.web` 采用多阶段构建（`node:22-alpine` 执行 `npm ci && npm run build`，将 `web/dist` 含 `plates/*.webp` 与自托管 `*.woff2` 字体拷入 `nginx:1.27-alpine` 的 `/usr/share/nginx/html`）：

```bash
cd /srv/harbor
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env config -q
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env build --pull harbor-web
```

> 期望回执：构建成功且输出 `dist/index.html`、`dist/art.html`、`dist/space.html`；`harbor-web` 现网容器在构建期间未重启。

---

## 3. `setsid` 平滑重建并切换 `harbor-web`

凡触碰 443 `stream` 入口的 `harbor-web` 重建，一律使用 `setsid` 脱离 SSH 会话执行：

```bash
cat > /root/harbor-redesign-up.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /srv/harbor
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d --no-deps harbor-web
sleep 3
docker exec harbor-web nginx -t
wget -q -O - http://127.0.0.1:8081/healthz
docker exec harbor-web ls -lh /usr/share/nginx/html/plates/
EOF

setsid bash /root/harbor-redesign-up.sh >/root/harbor-redesign-up.log 2>&1 < /dev/null &
sleep 8
cat /root/harbor-redesign-up.log
```

> 期望回执：
>
> - `nginx: configuration file /etc/nginx/nginx.conf test is successful`
> - `ok`（`/healthz` 返回 200）
> - `/usr/share/nginx/html/plates/` 列出 5 张底图（`home-desktop.webp`、`home-mobile.webp`、`cv-desktop.webp`、`art-desktop.webp`、`space-desktop.webp`，43–135 KB）。

---

## 4. 上线后四域验收清单（必跑）

### 4.1 协议层与资源直出核查（VPS1 或本机终端）

```bash
D=xn--my-qc1d4t.world

# 1) 四域页面与 SPA /cv 刷新回退均返回 200
curl -s -o /dev/null -w 'apex=%{http_code}\n'      "https://${D}/"
curl -s -o /dev/null -w 'cv=%{http_code}\n'        "https://${D}/cv"
curl -s -o /dev/null -w 'art=%{http_code}\n'       "https://art.${D}/"
curl -s -o /dev/null -w 'space=%{http_code}\n'     "https://space.${D}/"

# 2) 5 张建筑底图可正常直出 WebP（检查主域、art.、space. 均无 404/HTML 回退）
curl -sI "https://${D}/plates/home-desktop.webp"      | grep -iE '^(HTTP/|content-type:)'
curl -sI "https://${D}/plates/cv-desktop.webp"        | grep -iE '^(HTTP/|content-type:)'
curl -sI "https://art.${D}/plates/art-desktop.webp"   | grep -iE '^(HTTP/|content-type:)'
curl -sI "https://space.${D}/plates/space-desktop.webp" | grep -iE '^(HTTP/|content-type:)'

# 3) 后端 API 与私密媒体物理隔离未被破坏
curl -s -o /dev/null -w 'public_api=%{http_code}\n'       "https://art.${D}/api/v1/public/artworks"                                      # 期望 200
curl -s -o /dev/null -w 'anon_private_api=%{http_code}\n' "https://space.${D}/api/v1/media/00000000-0000-0000-0000-000000000000"          # 期望 401
curl -s -o /dev/null -w 'internal_direct=%{http_code}\n'  "https://space.${D}/_private_media/test.webp"                                   # 期望 404
```

### 4.2 浏览器实测验收（桌面 + 手机）

1. **Apex `/`**（`https://xn--my-qc1d4t.world/`）：
   - 桌面与手机分别加载 `home-desktop.webp` / `home-mobile.webp`，无白边、无拉伸；
   - 悬停或键盘 `Tab` 聚焦建筑屏 / 底部泊位槽 / 右上角标牌，确认三点探照灯联动与白色工程引线扫通；
   - 点击 `BERTH 01 — 工程与架构 /CV ↗` 进入 `/cv`；点击 `BERTH 02` 跳转 `art.`。
2. **`/cv` 塔楼指挥桥**（`https://xn--my-qc1d4t.world/cv`）：
   - 刷新页面确认 Nginx `try_files` 直出不报 404；
   - 右上角仅显示 `01 CV` 与 `02 ART.`，**全页零 `SPACE.` 链接**；
   - 点击三块操控屏均展开 `0°` 右侧架构详单抽屉（`Esc` 可关闭）；
   - 点击 `下载 PDF ↗` 检查打印预览为纯白底黑字完整履历。
3. **`art.` 清水混凝土美术馆**（`https://art.xn--my-qc1d4t.world/`）：
   - 全页零蓝色偏（含选字与滚动条）、零 `SPACE.` 入口；
   - 真实公开作品经 `matrix3d` 挂入纯白卡纸展墙（若无公开作品则展示诚实空态，无假图兜底）；
   - 点击作品弹出 `#121212` 无损灯箱，验证 `← / →` 切换、滚轮缩放无页面滚动抖动、`Esc` 关闭。
4. **`space.` 90° 俯拍策展桌面**（`https://space.xn--my-qc1d4t.world/`）：
   - 白名单登录正常（无注册入口）；
   - 左侧卡纸拖图完成 `01 选图 -> 02 名称 · 分类 -> 03 发布至 ART. ↗`，发布后右侧印张堆叠实时更新；
   - 点击右侧印张堆叠展开作品库抽屉测试编辑/切换公开私密/删除；
   - 使用 Owner 账号确认右下角可见《`LOG / 审计`》笔记本并能打开只读审计抽屉；使用 Partner 账号确认该笔记本彻底不可见。

### 4.3 可选：同步启用 M2.5 轻量生产护栏

本次合并一并包含 `scripts/backup_harbor.sh` 加固、`scripts/verify_backup_freshness.py` 与 `deploy/systemd/` 定时备份/月度恢复演练单元。若 VPS1 尚未安装这些定时器，请按 [M2.5 轻量生产化运维手册](2026-12-03-m2-5-ops-runbook.md) 顺手启用。

---

## 5. 30 秒极速回滚预案

若新前端出现视觉或兼容异常，直接用上线前留底镜像恢复 `harbor-web`（零影响 `harbor-api` / PG / Redis 数据）：

```bash
cat > /root/harbor-redesign-rollback.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /srv/harbor
WEB_IMG=$(grep -E '^HARBOR_WEB_IMAGE=' deploy/compose/.env | cut -d= -f2- || echo "harbor-web:m2")
docker tag harbor-web:rollback-pre-redesign "${WEB_IMG}"
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d --no-deps --no-build harbor-web
sleep 3
docker exec harbor-web nginx -t
wget -q -O - http://127.0.0.1:8081/healthz
EOF

setsid bash /root/harbor-redesign-rollback.sh >/root/harbor-redesign-rollback.log 2>&1 < /dev/null &
sleep 8
cat /root/harbor-redesign-rollback.log
```

> 如需连同代码工作区回退，可在回滚后执行 `git checkout <PREV_SHA>`（如合并前的 `17f82c3`）。

---

## 6. 服务器变更记录（执行后按 `AGENTS.md` 追加）

| 时间 (UTC+8) | 变更内容                                               | 执行命令                                  | 回执摘要                                                                                                                                                                                                                                                                            | 回滚方式                                        |
| :----------- | :----------------------------------------------------- | :---------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------- |
| 2026-12-04 12:27（部署完成）<br>12:37–12:45（复核） | VPS1 部署 `master`（`afae3ed`，动效版）`harbor-web`（纯前端发布；`harbor-api`/PostgreSQL/Redis 零中断） | 构建 `docker compose … build --pull harbor-web`<br>切换 `setsid bash /root/harbor-redesign-up.sh` | 镜像 `harbor-web:m2` 构建 04:27:28Z、容器重建 04:27:32Z；`nginx -t` 成功；`/healthz`=`ok`；plates 5 张（42.9–132.2 KB）<br>apex=200 cv=200 art=200 space=200<br>home/cv/art/space → HTTP/2 200 `content-type: image/webp`（68234/43896/75704/135364 B）<br>public_api=200 anon_private_api=401 internal_direct=404<br>Chromium 桌面：四域渲染正常；跨子域过渡 `/→art.`、`/→/cv` 落点正确；`/cv`、`art.` 均 0 个 `SPACE.` 链接；`art.` 零蓝 `#0E0E10` 诚实空态；`space.` 白名单登录无注册入口<br>⚠ 手机 Safari/WebKit 未在本环境实测（Chromium、视口固定 1010px）；`matchMedia(≤767px)→home-mobile.webp` 已接线且资源 200，真机 iOS 待主人点验 | `setsid bash /root/harbor-redesign-rollback.sh`（回滚至 `harbor-web:rollback-pre-redesign`） |

> 说明：本次 `harbor-web` 前端切换完成于 **2026-12-04 04:27Z**（`/root/harbor-redesign-up.log`：`Recreate → Started → nginx -t 成功 → ok → plates 列表`）；`04:37–04:45Z` 复核执行 §4.1 协议验收与 Chromium 桌面实测。手机 Safari（WebKit `h-dvh`/`clip-path`）与真实 iOS 设备尚待主人点验（对应 `.dfs/handoff.md` 开放风险 3）。
