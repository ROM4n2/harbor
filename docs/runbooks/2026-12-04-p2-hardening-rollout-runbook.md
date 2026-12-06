# Harbor P2 安全加固上线运维手册（2026-12-04）

> 本文面向仓库主人本人在 VPS1（2C4G Ubuntu）落地安全审计整改：`#6`（P1 IDOR + P3 低危）、`#7`（P2 十二项加固）、`#8`（非 root nginx 目录属主补丁）。
> 代码基线：`027ab83` → `989bf81`（合并 #7）→ `b027543`（合并 #8）。
> 本次**改动容器运行身份（`harbor-web`/`harbor-api` 转非 root）、启用 PostgreSQL TLS、轮换 DB/Redis 口令**，属 M2 以来影响面最大的一次切换。
> 所有真实凭据仅存于 VPS1 本地 `deploy/compose/.env`（600），严禁入库；本文不含口令、证书私钥与公网 IP。

---

## 1. 变更内容与影响面

| 组件 | 变更 | 中断预期 |
|---|---|---|
| `harbor-web` | `USER nginx`(101)、`cap_drop: ALL`、显式 TLS cipher、`ssl_prefer_server_ciphers off` | 重建期间 1–3 秒 |
| `harbor-api` | `USER harbor`(100:101)、启动强制 `sslmode=verify-full`、同源写校验、登录限流 | 重建期间约 30–60 秒 |
| `harbor-postgres` | `ssl=on` + 服务端证书、口令轮换 | 重启约 5–10 秒 |
| `harbor-redis` | 口令轮换（3 字符 → 48 hex） | 重启约 3 秒 |
| 宿主 | `net.ipv4.ip_unprivileged_port_start=80` | 无 |

## 2. 前置：低端口 sysctl（必然要求）

非 root nginx 需绑定 `listen 443`（stream SNI 分流）与 `listen 80`。容器使用 `network_mode: host`，`cap_add: NET_BIND_SERVICE` 对非 root 进程不生效，且 `net.*` sysctl 属宿主网络命名空间，容器内无法修改，只能在宿主动手：

```bash
printf 'net.ipv4.ip_unprivileged_port_start=80\n' > /etc/sysctl.d/99-harbor-unprivileged-ports.conf
sysctl --system
sysctl -n net.ipv4.ip_unprivileged_port_start   # 必须为 80
```

取值只放宽到 80（而非 0），1–79 仍受限。

回执：`unprivileged_port_start=80`。

## 3. 前置：PostgreSQL TLS 证书

`/opt/harbor/certs/db/`（挂载至 postgres 与 api 容器）：

```bash
install -d -m 755 /opt/harbor/certs/db && cd /opt/harbor/certs/db
openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -nodes \
  -keyout ca.key -out ca.crt -subj "/CN=Harbor DB CA"
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr \
  -subj "/CN=harbor-postgres"
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
  -days 825 -sha256 -out server.crt \
  -extfile <(printf "subjectAltName=DNS:harbor-postgres,DNS:localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\n")
chmod 600 ca.key server.key && chmod 644 ca.crt server.crt
chown root:root ca.key ca.crt server.crt
chown 70:70 server.key       # 70 = postgres 容器内 uid
rm -f server.csr ca.srl
```

四个硬性约束（任一不满足 postgres 拒绝启动或 verify-full 失败）：

1. 目录必须 `755`——`700` 会让容器内 postgres(70) 无法 traverse；
2. `server.key` 必须 `chown 70:70` 且 `600`；
3. SAN 必须含 `DNS:harbor-postgres`（容器 DNS 名），否则 `verify-full` 主机名校验失败；
4. `HARBOR_DATABASE_URL` 的 `sslrootcert` 指向**容器内**路径 `/etc/harbor/certs/ca.crt`。

无风险演练（不触碰现网库，验证证书链 + SAN + key 权限）：

```bash
docker run -d --name pg-tls-drill --add-host harbor-postgres:127.0.0.1 \
  -e POSTGRES_PASSWORD='drill-only-pass' -e POSTGRES_USER=harbor -e POSTGRES_DB=harbor \
  -v /opt/harbor/certs/db:/etc/harbor/certs:ro \
  postgres:16-alpine@sha256:f2f98726820d0342055351c6e9d36e705f5bfffb3dd53ff556325114b08afb6d \
  -c ssl=on -c ssl_cert_file=/etc/harbor/certs/server.crt \
  -c ssl_key_file=/etc/harbor/certs/server.key -c ssl_ca_file=/etc/harbor/certs/ca.crt
docker exec pg-tls-drill psql "host=harbor-postgres user=harbor dbname=harbor \
  sslmode=verify-full sslrootcert=/etc/harbor/certs/ca.crt" \
  -c "select ssl, version from pg_stat_ssl where pid = pg_backend_pid();"
docker rm -f pg-tls-drill
```

回执：`t | TLSv1.3`。

## 4. 非 root 权限矩阵

| 路径 | 目标属主/权限 | 原因 |
|---|---|---|
| `/opt/harbor/certs`（目录） | `755 root:root` | nginx(101) 需 traverse；原为 `700` 导致证书 `Permission denied` |
| `/opt/harbor/certs/privkey.pem` | `640 root:101` | nginx 私有可读；acme.sh 默认 `600 root` 非 root 读不到 |
| `/opt/harbor/certs/fullchain.pem` | `644` | 公开证书 |
| `/srv/harbor/deploy/nginx/nginx.conf` | `644` | 单文件挂载，原 `600 root` 导致 `open() nginx.conf failed (13)` |
| `/srv/harbor/logs/nginx` | `101:101` 递归 | 非 root nginx 写 access/error log |
| `compose_harbor-media` 卷 | `100:101` 递归 | API(100:101) 写 public/private 媒体 |

```bash
chmod 755 /opt/harbor/certs
chown root:101 /opt/harbor/certs/privkey.pem && chmod 640 /opt/harbor/certs/privkey.pem
chmod 644 /opt/harbor/certs/fullchain.pem /srv/harbor/deploy/nginx/nginx.conf
chown -R 101:101 /srv/harbor/logs/nginx
docker run --rm -v compose_harbor-media:/m alpine:3.21 chown -R 100:101 /m
```

## 5. 口令轮换与 `.env` 切换

原 `HARBOR_POSTGRES_PASSWORD` / `HARBOR_REDIS_PASSWORD` 均为 3 字符（能通过旧校验，无法被发现）。轮换为 48 hex（`[0-9a-f]`，规避 `@ : / ? & # $` 破坏 URL 或触发 compose 插值）。

关键顺序（`POSTGRES_PASSWORD` 环境变量仅在数据目录为空时生效，改 `.env` 不会改库内口令）：

```bash
DC="docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env"
cp -a deploy/compose/.env "deploy/compose/.env.bak.$(date +%Y%m%d%H%M%S)"

NEWPG="$(openssl rand -hex 24)"; NEWREDIS="$(openssl rand -hex 24)"
$DC exec -T harbor-postgres psql -U harbor -d harbor -c "ALTER USER harbor WITH PASSWORD '$NEWPG';"
# 再以脚本逐行改写 .env 的三个 key（HARBOR_POSTGRES_PASSWORD / HARBOR_REDIS_PASSWORD / HARBOR_DATABASE_URL）
chmod 600 deploy/compose/.env
$DC config -q && echo CONFIG_OK
```

`HARBOR_DATABASE_URL` 终态形如：

```text
postgres://harbor:<48hex>@harbor-postgres:5432/harbor?sslmode=verify-full&sslrootcert=/etc/harbor/certs/ca.crt
```

## 6. 分级重启与验收

```bash
$DC up -d --force-recreate harbor-postgres harbor-redis
sleep 8 && $DC exec -T harbor-postgres psql -U harbor -d harbor -tAc "show ssl;"        # on

$DC up -d --force-recreate harbor-api
sleep 6 && curl -s -o /dev/null -w 'readyz=%{http_code}\n' http://127.0.0.1:18080/readyz # 200

$DC up -d --no-deps harbor-web
sleep 5 && ss -lntp | grep -E ':(443|80|8444)\b'
```

验收回执（2026-12-04 实际）：

```text
harbor-api       Up (healthy)   harbor-api:m2
harbor-postgres  Up (healthy)   postgres:16-alpine@sha256:f2f9…
harbor-redis     Up (healthy)   redis:7-alpine@sha256:7f7d…
harbor-web       Up (healthy)   harbor-web:m2

readyz=200
uid=101(nginx) gid=101(nginx)
nginx 1 master + 2 worker，全部 nginx 用户，无 root
pg_stat_ssl 中 ssl=true 连接数 = 2（api 走 TLS）
TLSv1.2 / Cipher ECDHE-ECDSA-AES128-GCM-SHA256（#6 显式 cipher 生效）
HTTP/2 200（域名直连）；80 → 301
```

## 7. 实际遇到的启动阻塞与根因

本次上线在容器级暴露出 5 个问题，均无法被 `docker compose config -q` 或现有 CI 发现：

| # | 现象 | 根因 | 修复 |
|---|---|---|---|
| 1 | `server does not support SSL` | `ssl=on` 属 `#7` 变更，未合并前 master 的 compose 无该参数 | 先合并/演练，再用一次性 `pg-tls-drill` 容器验证证书 |
| 2 | `conf.d is not writable`，envsubst 失败 | `Dockerfile.web` 转 `USER nginx` 时漏 chown `/etc/nginx/conf.d` | PR #8（`7c55f64`） |
| 3 | `open() "/etc/nginx/nginx.conf" failed (13)` | 宿主 `nginx.conf` 为 `600 root`（12-02 遗留） | `chmod 644` |
| 4 | `cannot load certificate ... Permission denied` | `/opt/harbor/certs` 目录 `700 root`，nginx 无法 traverse | `chmod 755` |
| 5 | `open() "/var/run/nginx.pid" failed (13)` | `/var/run` 是指向 `/run` 的软链，chown 只改了链接 | PR #8（`a42ba25`）改为 chown 真实目录 `/run` |

过程性事实：`--force-recreate` 停止旧 web 容器时因 nginx 长连接（`proxy_timeout 1h`）等待超 10 秒宽限期，被 SIGKILL，`exit=137` 属正常停止方式，非崩溃根因。

## 8. 回滚

```bash
cd /srv/harbor
# 1) .env 回退（含旧口令）
LATEST_BAK=$(ls -t deploy/compose/.env.bak.* | head -1)
OLD_PG=$(grep '^HARBOR_POSTGRES_PASSWORD=' "$LATEST_BAK" | cut -d= -f2-)
DC="docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env"
$DC exec -T harbor-postgres psql -U harbor -d harbor -c "ALTER USER harbor WITH PASSWORD '$OLD_PG';"
cp -a "$LATEST_BAK" deploy/compose/.env

# 2) 镜像回退（切换前已打标签）
docker tag harbor-api:rollback-20261204 harbor-api:m2
docker tag harbor-web:rollback-20261204 harbor-web:m2
$DC up -d --force-recreate harbor-postgres harbor-redis harbor-api harbor-web

# 3) sysctl 撤销（可不撤，对现网无副作用）
rm -f /etc/sysctl.d/99-harbor-unprivileged-ports.conf && sysctl --system
```

注意：新版 api 启动即强制 `verify-full`，**无法用「改回 sslmode=disable」应急**；证书链故障时唯一快速回退路径是回退镜像。

## 9. 遗留与跟进

- `.env.bak.*` 内含旧的 3 字符口令，确认无需回滚后删除。
- `harbor-web-legacy-20261204`（切换时的旧容器）稳定运行后删除。
- `deploy/nginx/nginx.conf` 第 1 行 `user nginx;` 在非 root master 下已无意义，仅产生 `[warn]`，可后续清理。
- CI 缺少镜像级 smoke（`docker build` + `nginx -t` / 容器启动），本次 5 个问题全部只能靠线上试错暴露，建议补门禁。
- 新口令应存入密码管理器；`.env` 保持 `600` 且不入库。

## 10. 公开前 F2 凭据核对与轮换清单（ADR-0004）

仓库转为 Public 前（配合 F1 全历史 `gitleaks` / `trufflehog` 扫描），由仓库主人在 VPS1 逐项核对以下凭据并记录回执：

| 凭据项 | 现状与核对动作 | 回执要求 |
|---|---|---|
| PostgreSQL `harbor` 口令与 Redis 口令 | 已于 2026-12-04（§5）轮换为 48 hex；若 F1 历史扫描命中旧值以外的泄露，立即按 §5 重新轮换 | 确认 F1 命中项均非现网口令 |
| `HARBOR_SESSION_SECRET` | 核对 `deploy/compose/.env` 为 ≥32 字节强随机值且从未出现在 Git 历史；若曾泄露则轮换并重启 `harbor-api`（旧会话自动失效） | 记录轮换时间（若变更） |
| Aliyun RAM 子账号 AK/Secret（`/root/.acme.sh/myali.env`） | 核对仅限最小 DNS TXT 权限且从未进入 Git 历史；若 F1 命中任何 `LTAI...` 立即在阿里云控制台吊销并重建 | 控制台吊销/新建回执 |
| PostgreSQL `harbor_ro` 口令（`/etc/harbor/mcp.env`） | 2026-12-06 新建时使用 36 位随机串且未入库；随 `harbor-mcp` 降权（`2026-12-06-mcp-ops-runbook.md` §3）一并核验权限 `0640 root:harbor-mcp` | 权限与 `harbor_ro` 登录验证 |
