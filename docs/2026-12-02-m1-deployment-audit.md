# Harbor M1 部署：实状核实与执行清单（2026-12-02）

> 本文是 `2026-12-02-m1-deployment-runbook.md` 的**审计记录与勘误**，不替代原手册。
> 记录人不接触服务器：所有 VPS 侧操作由仓库主人本人执行；本文件不含真实 IP、口令、证书或私钥。
> "实测" = 仓库主人本机只读探测（DNS/TCP/TLS）或仓库主人在 VPS 上执行的只读命令回执。

---

## 1. 已核实事实（2026-12-02）

| 项 | 观测 | 结论 |
|---|---|---|
| DNS | `@` / `art` / `space` 三条 A 记录均解析到同一 `<VPS1_IP>` | 解析生效，M1 前置满足 |
| 443/tcp | `sing-box` 监听 `*:443`（`/usr/bin/sing-box -D /var/lib/sing-box -C /etc/sing-box run`，单元 `sing-box.service`），TLS 回落自签 `CN=www.bing.com` | 原手册称的 "anytls" 实为 **sing-box** 承载；迁移须改 sing-box JSON |
| 80/tcp | **空闲**，无监听 | `harbor-web` 可直接绑定 80，无需腾端口 |
| IPv6 | `ip -6 addr show scope global` 为空 | **无全局 IPv6**；必须删掉 `http.conf.template` 的 `listen [::]:80` 与 `stream.conf.template` 的 `listen [::]:443`，否则 nginx 启动失败 |
| Docker | `docker: command not found`（compose 亦无） | **硬阻塞**：须先安装 Docker Engine + compose v2 插件才能 build/up |
| SSH | 入口为高位自定义端口（Ubuntu 22.04 / OpenSSH 8.9），root 登录 | 与"服务器操作由本人执行"边界一致 |

## 2. 原手册勘误（执行时会阻断或放大风险）

| 级别 | 位置 | 问题 | 处置 |
|---|---|---|---|
| P0 | 环境 | 未假定 Docker 缺失（当前 `docker` 命令不存在） | 先装 Docker Engine + `docker-compose-plugin`（§3.0） |
| P0 | 模板 | 无全局 IPv6 却监听 `[::]:80` / `[::]:443` | 删除两处 `[::]` 监听 |
| P0 | §2 迁移 | "anytls" 实为 `sing-box`；改的是 `/etc/sing-box/*.json` 的 inbound `listen`/`listen_port`，改后 `sing-box check` 再 `systemctl restart sing-box` | 见 §3.5 |
| P0 | 构建 | 缺 `.dockerignore`：构建上下文为仓库根，`COPY web/ ./` 会带入本机 `web/node_modules`（仅 win32 esbuild，约 155 MB）与 `web/dist`，覆盖 `npm ci` 的 Linux 依赖 | 新增 `deploy/compose/.dockerignore` 排除 `web/node_modules`、`web/dist`、`.git`、`.dfs` |
| P0 | §1.2 证书 | `/etc/letsencrypt/live/<domain>/` 内为**符号链接**，单目录 bind-mount 断链，nginx 启动失败 | `acme.sh --install-cert` 落**真实文件**到 `/opt/harbor/certs`，`.env` 设 `HARBOR_SSL_CERT_DIR=/opt/harbor/certs` |
| P1 | §3 顺序 | "先停 443、再 up --build"：2C4G 上 npm ci+vite build 数分钟，代理全断 | 先 `docker compose build`（sing-box 仍占 443），再切端口 + `up -d`，窗口压到秒级 |
| P1 | `stream.conf.template` | `proxy_timeout 300s` 掐断长连接隧道 | 改 `proxy_timeout 1h;` |
| P2 | §3.4 | `docker exec nginx -t` 是启动后检查；证书缺失会 crash-loop | 证书先就位，`up` 后立即 `nginx -t` 并存 `docker compose logs` |
| P2 | 基础镜像 | 需确认 `nginx:1.27-alpine` 编译含 `--with-stream` | 装好 docker 后 `docker run --rm nginx:1.27-alpine nginx -V 2>&1 | tr ' ' '\n' | grep -i stream` |
| P3 | 安全头 | `location /assets/` 的 `add_header` 会覆盖父级（HSTS/nosniff 在静态资源失效） | M1 接受，记 M2 待办 |

## 3. 服务器侧执行清单（root，本人执行）

> 占位符：`<EMAIL>`、`<ALI_RAM_AK>`/`<ALI_RAM_SK>`、`<PROXY_SNI>`、`<VPS1_IP>`。原则：先装环境 → 先构建 → 后切换 → 验收留证。

### 3.0 安装 Docker Engine + compose v2（一次性）

```bash
apt-get update
apt-get install -y ca-certificates curl gnupg
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo $VERSION_CODENAME) stable" \
  > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
docker --version && docker compose version
docker run --rm nginx:1.27-alpine nginx -V 2>&1 | tr ' ' '\n' | grep -i stream
```

### 3.1 签发泛域名证书（DNS-01，不依赖 80）

```bash
apt-get install -y socat cron
curl -fsSL https://get.acme.sh | sh -s email=<EMAIL>
export Ali_Key='<ALI_RAM_AK>' Ali_Secret='<ALI_RAM_SK>'   # RAM 子账号，仅 AliyunDNSFullAccess
~/.acme.sh/acme.sh --set-default-ca --server letsencrypt
~/.acme.sh/acme.sh --issue --dns dns_ali --keylength ec-256 \
  -d xn--my-qc1d4t.world -d '*.xn--my-qc1d4t.world'
install -d -m 700 /opt/harbor/certs
~/.acme.sh/acme.sh --install-cert -d xn--my-qc1d4t.world --ecc \
  --key-file /opt/harbor/certs/privkey.pem \
  --fullchain-file /opt/harbor/certs/fullchain.pem \
  --reloadcmd 'docker exec harbor-web nginx -s reload 2>/dev/null || true'
chmod 644 /opt/harbor/certs/fullchain.pem; chmod 600 /opt/harbor/certs/privkey.pem
openssl x509 -in /opt/harbor/certs/fullchain.pem -noout -subject -ext subjectAltName -dates
```

### 3.2 准备 `.env`（不入库）

```bash
cp deploy/compose/.env.example deploy/compose/.env
# 填：HARBOR_PROXY_SNI=<PROXY_SNI>；HARBOR_ANYTLS_PORT=8443；HARBOR_HTTPS_INTERNAL_PORT=8444；HARBOR_SSL_CERT_DIR=/opt/harbor/certs
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env config -q
```

### 3.3 构建（sing-box 仍在 443，代理不断）

```bash
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env build
```

### 3.4 迁移 sing-box 到本地回环

```bash
cp -a /etc/sing-box /root/sing-box.bak.$(date +%F)
# 编辑 inbound：listen="127.0.0.1"，listen_port=8443（原 443）；其余字段不变
sing-box check -c /etc/sing-box && systemctl restart sing-box
ss -tulnp | grep -E ':(443|8443)\b'      # 期望：127.0.0.1:8443 在听，443 已释放
```

### 3.5 启动 harbor-web 接管 80/443

```bash
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d
docker exec harbor-web nginx -t
```

### 3.6 验收（VPS 本机穿透 stream 层）

```bash
D=xn--my-qc1d4t.world
curl -sI --resolve $D:443:127.0.0.1 https://$D/ | head -3
curl -sI --resolve art.$D:443:127.0.0.1 https://art.$D/ | head -3
curl -s -o /dev/null -w 'private=%{http_code}\n' --resolve space.$D:443:127.0.0.1 https://space.$D/_private_media/test   # 404
curl -s -o /dev/null -w 'space_root=%{http_code}\n' --resolve space.$D:443:127.0.0.1 https://space.$D/                # 503
openssl s_client -connect 127.0.0.1:443 -servername $D </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer
```

外部验收（ClashVerge 代理连通、手机 4G 直连绿锁）按原手册 §4。

### 3.7 1 分钟回滚

```bash
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env down
# sing-box inbound 改回 listen_port 443（listen 恢复 :: 或 0.0.0.0）→ sing-box check → systemctl restart sing-box
ss -tulnp | grep ':443\b'
```

## 4. 尚待确认

| 未知量 | 确认方式 | 用途 |
|---|---|---|
| `HARBOR_PROXY_SNI` | 脱敏打印 `/etc/sing-box/*.json` 的 inbound `tls`/`server_name`，并对照本机 Clash 节点 `sni:` | 决定 `map` 显式条目；证书 CN=`www.bing.com`，疑似该值 |
| sing-box 版本 | `sing-box version`（anytls inbound 需 ≥ 1.11） | 判断迁移可行性 |
| 防火墙 | `ufw status` / 云安全组 | 确认 80/443 对外可达 |

## 5. 变更记录

- 2026-12-02：建立本文档；记录 DNS 生效、443/80 现状、SSH 入口不在 22；列出原手册 P0/P1 勘误与服务器侧清单。未执行任何服务器或仓库变更。
- 2026-12-02：据 VPS 回执更新 §1（443=sing-box、80 空闲、无 IPv6、无 Docker）、新增 §3.0 Docker 安装、§3.4 改为 sing-box 迁移。
