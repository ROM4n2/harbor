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
| P0 | 构建 | 缺 `.dockerignore`：构建上下文为仓库根，`COPY web/ ./` 会带入本机 `web/node_modules`（仅 win32 esbuild，约 155 MB）与 `web/dist`，覆盖 `npm ci` 的 Linux 依赖 | 在**仓库根**新增 `.dockerignore`（构建上下文即仓库根 `context: ../..`）排除 `web/node_modules`、`web/dist`、`.git`、`.dfs` |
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
- 2026-12-02：完成上线：sing-box 迁 `127.0.0.1:8443`，harbor-web 接管 80/443，本机穿透验收全绿；补记 `hostnames;`、IDN 手动 DNS、`.dockerignore` 位置三条勘误（§6）。
- 2026-12-02：证书续期改全自动：新增 `dns_myali` 钩子（`deploy/acme/`）解决阿里云 IDN(Unicode) zone 的 `dns_ali` 失败；selftest 通过、`Le_Webroot=dns_myali`、acme cron 就位，续期后自动 reload nginx。
- 2026-12-02：部署加固：`nginx worker_connections 4096`；`harbor-web` 增加 healthcheck，探测容器内 `127.0.0.1:8081/healthz`（原 `http://127.0.0.1/` 会被站点 vhost 301 跳到 https 落入代理自签而误判 `unhealthy`），PR #2 合入 master。
- 2026-12-02：补充「443 抖动断 SSH」根因分析（§7）：管理 SSH 被本地 Clash 经本机 443 代理回环承载，宿主机健康；修复为 Clash 直连规则。

## 6. 上线执行结果与新增勘误（2026-12-02）

执行结论：M1 已在 VPS1 上线，通过**本机穿透 stream 层**验收（外部终验由主人执行）。

### 6.1 实测最终状态（VPS 回执）

| 端口 | 监听 | 归属 |
|---|---|---|
| 80 | `0.0.0.0:80` | nginx（harbor-web，host 网络） |
| 443 | `0.0.0.0:443` | nginx stream（`ssl_preread`） |
| 8444 | `127.0.0.1:8444` | nginx http vhost（apex/art/space，TLS 终止） |
| 8443 | `127.0.0.1:8443` | sing-box（anytls，原 443） |

验收结果：主域 `HTTP/2 200`；art `HTTP/2 200`；`_private_media` `404`；space 根 `503`；80→https `301`；
站点证书 `issuer=Let's Encrypt (YE1)`，SAN 含 `xn--my-qc1d4t.world` 与 `*.xn--my-qc1d4t.world`，有效期至 2027-03-02；
`openssl s_client -servername www.bing.com` 回落 sing-box 自签 `CN=www.bing.com` → 443 SNI 分流成立。

### 6.2 执行中新增勘误（已在仓库修正）

| 级别 | 位置 | 问题 | 处置（已提交） |
|---|---|---|---|
| P0 | `stream.conf.template` | `map` 的 `*.域名` 通配**必须带 `hostnames;`**，否则按字面量处理、永不匹配 → art/space 落到 `default`（sing-box），TLS 拿到 bing 自签、校验失败（`curl` 显示 000） | `map` 内加 `hostnames;`（commit a25076b） |
| P1 | 证书签发 | 阿里云 IDN 域名在云解析登记为 Unicode `my小宇.world`，acme.sh `dns_ali` 用 punycode 查 `DescribeDomainRecords` 报 `InvalidDomainName.Format`（RAM 已 `AliyunDNSFullAccess` 亦然） | 改 **acme.sh 手动 DNS 模式**（`--dns` 手动加 TXT + `--renew`），不依赖 API |
| P2 | 证书签发 | `acme.sh --install-cert` 在 `--issue` 失败后仍会执行，写出 0 字节 `fullchain.pem` | 失败后先 `rm -f /opt/harbor/certs/*.pem` 再重来 |
| P2 | `.dockerignore` 位置 | 构建上下文为仓库根（`context: ../..`），`.dockerignore` 必须在**仓库根**而非 `deploy/compose/` | 已置于仓库根 `.dockerignore` |

### 6.3 运维备忘

- 证书续期已改为**全自动**：`dns_myali` 钩子（`deploy/acme/`，用 Unicode zone 名调 alidns RPC，绕开 `dns_ali` 的 IDN punycode bug）已安装，`Le_Webroot=dns_myali`，acme.sh 每日 cron（`4,10,16,22` 点）自动续期，续期后 `docker exec harbor-web nginx -s reload`。凭据存 `/root/.acme.sh/myali.env`（600，root）。当前证书有效期至 2027-03-02，ARI 续期窗口 2027-02-01。
- 签发时添加的 `_acme-challenge` TXT 记录可删除。
- 生产部署顺序：改 sing-box 配置并 `sing-box check` →（低峰）`systemctl restart sing-box` 释放 443 → `docker compose up -d` 由 nginx 接管 80/443 → `nginx -t` + 验收；回滚见 §3.7。
- 已知量均已确认：`HARBOR_PROXY_SNI=www.bing.com`、sing-box 1.14.5（anytls 支持）、`ufw` 未启用（云安全组放行）。
- **443 抖动会连带断 SSH**（该 VPS 实测特性）：重启 sing-box 或 docker 重建 harbor-web（都会让 443 监听瞬间消失/重建）时，SSH 会话被踢断且 1~2 分钟内重连被拒。因此动 443 的操作（删/建容器、重启 sing-box）须整段放进 `setsid` 独立会话的脚本里跑（`rm` 也不能在前台，否则抖动把 bash 连坐），或直接从服务商 VNC 控制台执行（`setsid` 重建模板见 §7.3）。

## 7. 「443 抖动断 SSH」根因与修复（2026-12-02）

### 7.1 现象

重启 sing-box 或 docker 重建 `harbor-web`（均使 443 监听瞬间消失/重建）时，当前 SSH 会话被 `Connection closed` 踢断，1~2 分钟内重连被拒，随后自行恢复。

### 7.2 取证与根因（只读取证）

- **排除宿主问题**：`dmesg` 无 OOM/link down；`nf_conntrack_count` 23/65536；`iptables -P INPUT ACCEPT`、无 INPUT DROP/REJECT；掉线时刻 sshd 日志无 `Received signal 15`（未重启）。
- **决定性线索**：会掉线的 SSH 会话在 sshd 侧记录为 `Accepted ... from <VPS1_IP>`（服务器自身公网 IP），说明该 SSH **被本地 Clash 经本机 443 代理回环承载**；直连会话源 IP 为真实出口。
- **根因**：承载 SSH 的 443 代理连接与站点共用 443，抖动时代理连接一并断开，Clash 需重新拨号，故表现为「SSH 断 + 短暂连不上」。**非服务器故障。**

### 7.3 修复与规避

1. **管理 SSH 绕过代理（推荐）**：Clash 用 Rule 模式，规则顶部加 `IP-CIDR,<VPS1_IP>/32,DIRECT`（或 `DST-PORT,<管理SSH端口>,DIRECT`）。验证：`echo "$SSH_CONNECTION"` 首段应为真实出口而非 `<VPS1_IP>`；再抖 443 不再断。
2. **备选**：动 443 的操作整段放 `setsid` detached 脚本跑，或走服务商 VNC。重建模板：
   ```bash
   cat > /root/hu.sh <<'EOF'
   #!/bin/bash
   docker compose -f /srv/harbor/deploy/compose/docker-compose.yml \
     --env-file /srv/harbor/deploy/compose/.env up -d
   EOF
   setsid bash /root/hu.sh >/root/hu.log 2>&1 < /dev/null &
   ```
   删/建容器时需把 `docker rm -f $(docker ps -aq --filter name=harbor-web)` 也放进脚本（`rm` 不得在前台）。

### 7.4 噪声说明

- 13:30 前后一条 `sshd Received signal 15; terminating` 与 unattended-upgrades 升级 openssh 相关，为一次性重启，非反复掉线成因。
- docker `Container failed to exit within 10s of signal 3 - using the force` 是 nginx 对 SIGQUIT 响应慢、10s 后被 SIGKILL，属正常，不影响连通。
