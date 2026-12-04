# Harbor M2 部署与验收手册（2026-12-02）

> 本文面向仓库主人本人在 VPS1 上执行 M2（Go + PostgreSQL + Redis + `space.` 共创工作台 + `X-Accel-Redirect` 私密隔离 + 备份/恢复）上线与回滚。
> 所有凭据仅写入服务器本地 `deploy/compose/.env`（不入库）。动 443 重建 `harbor-web` 时注意 `docs/runbooks/archive/2026-12-02-m1-deployment-audit.md` §7.3 的 `setsid` 规则（避免 Clash 经 443 回环断连 SSH）。

---

## 1. 上线前核查与拉取 M2 代码（VPS1 本机）

VPS1 `/srv/harbor` 当前检出的是 M1（`master`），不含 `server/` 与 M2 Compose 服务定义；构建前必须先拉取 M2 代码：

```bash
df -h /var/lib/docker /var/backups
ss -tulnp | grep -E ':(80|443|8443|8444|18080)\b'   # 确认 18080 空闲

cd /srv/harbor
git fetch origin
# 若已合入 PR 到 master：
git checkout master && git pull --ff-only origin master
# 若在 PR 合并前先于测试/分支验证：
# git checkout feat/m2-backend-co-creation && git pull --ff-only origin feat/m2-backend-co-creation
```

## 2. 配置 `.env`（不入库）

在既有 M1 `.env` 基础上对照 `deploy/compose/.env.example` 补齐 M2 变量并**重新生成**强口令（切勿复用模板占位符；`HARBOR_SESSION_SECRET` 同时作为审计日志 `IPHashSalt`）：

```bash
openssl rand -hex 32   # 填入 HARBOR_SESSION_SECRET
openssl rand -hex 24   # 分别填入 HARBOR_POSTGRES_PASSWORD 与 HARBOR_REDIS_PASSWORD（hex 避免 URL 转义问题）
# 同步更新 HARBOR_DATABASE_URL 中的密码段，并设置：
# HARBOR_API_PORT=18080
# HARBOR_WEB_IMAGE=harbor-web:m2
# HARBOR_API_IMAGE=harbor-api:m2
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env config -q
```

## 3. 先构建、后启动、迁移与灌入白名单账号

```bash
# 1) 离线构建镜像（不影响现网 443）
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env build

# 2) 先启动数据库、Redis 与后端 API
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d harbor-postgres harbor-redis harbor-api

# 3) 校验健康与迁移状态
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env exec harbor-api /usr/local/bin/harbor-api migrate

# 4) 注入白名单账号（owner + partner，禁止公开注册）
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env exec \
  -e HARBOR_SEED_USERNAME=owner -e HARBOR_SEED_ROLE=owner -e HARBOR_SEED_PASSWORD='<STRONG_OWNER_PASS>' \
  harbor-api /usr/local/bin/harbor-api seed-user

docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env exec \
  -e HARBOR_SEED_USERNAME=partner -e HARBOR_SEED_ROLE=partner -e HARBOR_SEED_PASSWORD='<STRONG_PARTNER_PASS>' \
  harbor-api /usr/local/bin/harbor-api seed-user

# 5) 若需平滑切换 harbor-web（防 443 抖动断 SSH，用 setsid 执行）
cat > /root/harbor-m2-up.sh <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
cd /srv/harbor
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d harbor-web
docker exec harbor-web nginx -t
EOF
setsid bash /root/harbor-m2-up.sh >/root/harbor-m2-up.log 2>&1 < /dev/null &
```

## 4. 四项上线验收（必跑）

1. **三步发布与公私分区**：浏览器登录 `https://space.xn--my-qc1d4t.world`，上传一张图片分别测试「公开到 `art.`」与「仅两人私密可见」，确认公开作品立即出现在 `https://art.xn--my-qc1d4t.world` 且为 WebP。
2. **私密图物理隔离（401 / 404）**：
   ```bash
   D=xn--my-qc1d4t.world
   curl -s -o /dev/null -w 'anon_media=%{http_code}\n' https://space.$D/api/v1/media/00000000-0000-0000-0000-000000000000   # 期望 401
   curl -s -o /dev/null -w 'internal_private=%{http_code}\n' https://space.$D/_private_media/test.webp                   # 期望 404
   ```
3. **防爆破 429 + `Retry-After`**：连续输错密码至触发阈值（默认 5 次），确认响应 `429` 且返回 `Retry-After` 头与前端倒计时提示。
4. **备份与单次安全恢复演练**：
   ```bash
   bash scripts/backup_harbor.sh
   LATEST=$(ls -1dt /var/backups/harbor/* | head -1)
   bash scripts/restore_harbor.sh --backup-dir "$LATEST" --target-db harbor_drill --target-media-dir /tmp/harbor_media_drill
   # 验证表行数与文件后清理演练目录：rm -rf /tmp/harbor_media_drill
   ```

## 5. 1 分钟回滚至 M1

```bash
# 若当前以 feat/m2-backend-co-creation 试运行：
git checkout master
# 若 M2 已合入 master，则检出 M1 基线提交：git checkout <M1_COMMIT_SHA>
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d --build harbor-web
# 如需彻底停用 M2 后端：
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env stop harbor-api harbor-postgres harbor-redis
```
