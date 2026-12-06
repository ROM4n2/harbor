# Harbor M2.5 轻量生产化运维手册（2026-12-03）

> 本文面向仓库主人本人在 VPS1（2C4G Ubuntu）落地 M2.5 轻量生产化护栏（对应 [ADR-0002](../adr/0002-harbor-post-m2-evolution.md) 维度 E）：定时备份与新鲜度校验、月度恢复烟测、外部拨测告警、`fail2ban` / `unattended-upgrades` 基础加固，以及本机 Clash `DIRECT` 规则。所有真实凭据、Webhook URL 与服务器 IP 严禁入库。

---

## 1. 定时备份与新鲜度校验（`systemd timer`）

1. 在 `/srv/harbor/deploy/compose/.env`（不入库）按需配置：
   - `HARBOR_BACKUP_ROOT=/var/backups/harbor`
   - `HARBOR_RCLONE_REMOTE=<your-remote>:harbor-backups`（若配置则必须先安装 `rclone`；未安装时 `backup_harbor.sh` 将按永久配置错误立即返回退出码 `2` 并触发告警）
   - `HARBOR_BACKUP_WEBHOOK_URL=<https://your-webhook-placeholder>`（可选，任一备份非零退出时发送 JSON 告警）
2. 安装并启用 systemd 单元模板：
   ```bash
   sudo cp deploy/systemd/harbor-backup.service /etc/systemd/system/
   sudo cp deploy/systemd/harbor-backup.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now harbor-backup.timer
   sudo systemctl list-timers harbor-backup.timer
   ```
3. 手动验证单次备份与绝对 UTC 新鲜度（`latest-status.json`，默认最大允许 `26h`）：
   ```bash
   sudo systemctl start harbor-backup.service
   cat /var/backups/harbor/latest-status.json
   python3 scripts/verify_backup_freshness.py --status-file /var/backups/harbor/latest-status.json --max-age-hours 26
   ```

## 2. 月度隔离恢复演练（`restore_harbor.sh`）

1. 启用月度演练定时器（仅恢复至隔离库 `harbor_drill` 与临时目录 `/tmp/harbor-restore-drill.*`，严禁覆盖生产库与 `/var/lib/harbor/media`）：
   ```bash
   sudo cp deploy/systemd/harbor-restore-drill.service /etc/systemd/system/
   sudo cp deploy/systemd/harbor-restore-drill.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now harbor-restore-drill.timer
   ```
2. 首次人工烟测执行：
   ```bash
   sudo systemctl start harbor-restore-drill.service
   sudo journalctl -u harbor-restore-drill.service -n 50 --no-pager
   ```

## 3. 外部 HTTP 拨测与告警（VPS2 Uptime Kuma）

为避免监控与被监控同生共死（单机宕机时无法发告警），在 **VPS2** 上通过 Docker Compose 部署轻量 Uptime Kuma（仅监听本机回环并经反向代理/SSH 隧道访问管理界面，严禁裸露管理端口至公网），对以下 4 个核心端点配置 60 秒级探测与通知告警（Telegram / 邮件 / Webhook）：

1. **主域门户**：`https://xn--my-qc1d4t.world/` 与 `/cv`（HTTP `200`，关键字校验）
2. **公开作品集（`art.`）**：`https://art.xn--my-qc1d4t.world/api/v1/public/artworks`（HTTP `200` 且返回 JSON，兼验静态边缘与 Go API/PG 公开查询）
3. **私密工作台（`space.`）**：`https://space.xn--my-qc1d4t.world/`（HTTP `200`，验证子域 TLS 与 SPA 入口）
4. **API 内部就绪探针（`/readyz`）**：`http://127.0.0.1:18080/readyz` 仅绑定 VPS1 本机回环而不对公网暴露；在 Uptime Kuma 新建 **Push** 类型监控（心跳间隔 `60s`），由 VPS1 `systemd timer` 每分钟执行 `curl -sf http://127.0.0.1:18080/readyz >/dev/null && curl -sf "<KUMA_PUSH_URL>"` 上报，避免将 `/readyz` 暴露到公网。

验收方式：人为短暂停止 `harbor-web` 或 `harbor-api` 容器，确认 **1 分钟内**收到 VPS2 Uptime Kuma 告警并在恢复后收到恢复通知，将回执记入 §6 变更记录表。

## 4. 主机基础安全加固（`fail2ban` + `unattended-upgrades`）

```bash
sudo apt-get update
sudo apt-get install -y fail2ban unattended-upgrades
sudo dpkg-reconfigure --priority=low unattended-upgrades
```

- `/etc/fail2ban/jail.local` 建议仅启用 `sshd`（`bantime = 1h`、`findtime = 10m`、`maxretry = 5`），避免误封本机正常调试 IP。
- `/etc/apt/apt.conf.d/50unattended-upgrades` 仅勾选 `${distro_id}:${distro_codename}-security` 安全更新源，保持 `Automatic-Reboot "false"`，由人工择机维护重启。

## 5. 本机 Clash `DIRECT` 规则与 `setsid` 重建纪律

- 遵循 [M1 部署复盘](archive/2026-12-02-m1-deployment-audit.md)：
  1. 本机代理客户端必须为 VPS1 公网 IP（以及管理端口）配置 `IP-CIDR,<VPS1_IP>/32,DIRECT` 规则，避免 SSH 流量经 443 自建代理回环；
  2. VPS1 上凡重建或重启 `harbor-web`（触碰 443 `stream` 入口）的命令，一律通过 `setsid bash ... >/root/harbor-up.log 2>&1 < /dev/null &` 脱离当前 SSH 会话执行。

---

## 6. 变更记录（2026-12-04 启用轻量护栏，按 `AGENTS.md` 追加）

| 时间 (UTC+8) | 变更内容 | 执行命令 | 回执摘要 | 回滚方式 |
| :----------- | :------- | :------- | :------- | :------- |
| 2026-12-04 12:40 | 启用夜间备份定时器并手动跑通一次真实备份 | `install -m644 deploy/systemd/harbor-backup.* /etc/systemd/system/`；`systemctl enable --now harbor-backup.timer`；`systemctl start harbor-backup.service` | `[PASS] Backup completed at /var/backups/harbor/20261204T044045Z`；`[PASS] Backup fresh (age=0.00h <= 26.00h, SHA256SUMS verified)`；pgdump 5 表（artworks=1, media_assets=1），media.tar.gz 含 private/public 真实上传；下一次 `2026-12-05T03:16:55Z` | `systemctl disable --now harbor-backup.timer` |
| 2026-12-04 12:41 | 启用月度隔离恢复演练定时器并跑通首次隔离演练 | `systemctl enable --now harbor-restore-drill.timer`；`systemctl start harbor-restore-drill.service` | `[PASS] Restore drill completed into DB=harbor_drill`；恢复行数 `users=2 artworks=1 media_assets=1`；下一次 `2027-01-01T04:30:00Z` | `systemctl disable --now harbor-restore-drill.timer` |
| 2026-12-04 12:43 | 安装并启用 fail2ban（仅 sshd jail） | `apt-get install -y fail2ban`；写 `/etc/fail2ban/jail.local`（`bantime=1h`、`findtime=10m`、`maxretry=5`、`ignoreip` 含 `<VPS1_IP>`）；`systemctl enable --now fail2ban` | `active=enabled`；`Jail list: sshd`（读 `/var/log/auth.log`，当前 0 封禁） | `systemctl disable --now fail2ban`；`rm /etc/fail2ban/jail.local` |
| 2026-12-04 12:44 | 外部拨测（UptimeRobot / Better Stack） | 外部 SaaS 面板配置（端点见 §3） | **UNKNOWN**：服务器侧未观察到任何监控 UA（UptimeRobot/BetterStack/Pingdom 命中 0），需主人在外部面板确认/新建；四端点在 §3/§4 均实测 200 | 删除外部监控项 |
| — | `unattended-upgrades` | （未在本次显式清单，保持原状） | 当前 `masked` / `APT::Periodic::Unattended-Upgrade "0"`；建议主人择机按 §4 启用 security-only（`Automatic-Reboot false`） | 维持现状 |

> 备注：`fail2ban` 的 `ignoreip` 显式包含 `<VPS1_IP>`（VPS1 自身公网 IP）——因管理 SSH 经本机 Clash 以该公网 IP 回环承载（见 [M1 复盘](archive/2026-12-02-m1-deployment-audit.md) §7），不排除会误封管理通道。
>
> 备份为**本地**快照（`/var/backups/harbor`，保留 14 天）；未配置 `HARBOR_RCLONE_REMOTE`，故 `offsite_synced=false`，异地容灾仍待主人接入 rclone 远端。

## 7. 主机与边缘加固记录（2026-12-04 下午）

| 时间 (UTC+8) | 变更 | 回执要点 | 回滚 |
| :----------- | :--- | :------- | :--- |
| ~13:38 | 全量补丁 + 重启内核 | apt 安全更新=0；重启后 uname -r=5.15.0-204、reboot-required=NO | 快照/备份 |
| ~13:52 | 启用 security-only 自动更新 | APT::Periodic::Unattended-Upgrade "1"；Allowed origins 仅 jammy-security/ESM；apt-daily*.timer enabled | 还原 20auto-upgrades / 50unattended-upgrades |
| 14:01 | SSH 改仅密钥（root prohibit-password、MaxAuthTries 3） | sshd -T = passwordauthentication no；密码尝试 Permission denied (publickey)；key 登录 OK | 恢复 /root/sshd-config-backup-* 后 reload |
| 14:05 | 中和 sshd 冲突源 | 57-*.conf / allow_root.conf / 主配置 PermitRootLogin 均改；残留 active yes=NONE | 同上备份 |
| 14:05 | 启用 ufw | Status: active；默认 deny incoming；仅放行 32276/80/443(v4+v6) | ufw disable |
| 14:06 | .env 收权 | -rw------- (600) | 不建议放宽 |
| 14:10 | nginx 增加 CSP + Permissions-Policy | 四域响应头含 CSP；React 正常挂载、底图/作品图加载正常 | 恢复 /root/nginx-template-bak-* 并重生成+reload |

> 发现：deploy/nginx/stream.conf.template 未启用 proxy_protocol，http 层 $remote_addr 恒为 127.0.0.1，因此按 IP 的 nginx 限速与真实 IP 审计暂不可用。登录暴力破解已由应用层 Redis 限流（默认 5 次/15 分钟）兜底；后续如需 nginx 级限流，应先打通 stream→http 的 proxy_protocol + real_ip。

## 8. 边缘真实 IP 与限速（2026-12-04）

| 时间 (UTC+8) | 变更 | 回执要点 | 回滚 |
| :----------- | :--- | :------- | :--- |
| 16:07 | stream 启用 PROXY protocol + anytls 剥离器 | 443 统一 proxy_protocol on；HTTP `8444 ssl proxy_protocol` + real_ip_header；anytls 经 `127.0.0.1:8445 proxy_protocol` 剥离后转 8443。HTTP 200；`openssl s_client -servername www.bing.com` 经 443 握手正常 | 恢复 /root/nginx-pp-bak-* + 重生成/reload |
| 16:08 | 真实 IP 验证 | 外部请求 access log 由 `127.0.0.1` 变为真实出口 IP | 同上 |
| 16:11 | nginx 限速 | `harbor_api` 20r/s burst 40（art `/api/v1/public/`、space `/api/`）；`harbor_login` 12r/m burst 5；`/api/v1/media/` 排除；`limit_req_status 429`。并发 300 → 266×200/34×429；media 120 → 全 401 无 429 | 恢复 /root/nginx-rl-bak-* + reload |

> sing-box 1.14.5 入站不支持 PROXY 头，故用 nginx stream 8445 作为「接收 PROXY、转发原始负载」的剥离器，避免影响 anytls（含 SSH 通道）。

## 9. 容器与边界加固（2026-12-04）

| 时间 (UTC+8) | 变更 | 回执要点 | 回滚 |
| :----------- | :--- | :------- | :--- |
| 16:27 | Docker 日志轮转 + 最小权限 | 4 容器重建并 healthy：json-file max-size=10m ×3、security_opt=no-new-privileges、api CapDrop=ALL；apex 200；三域 200+CSP；anytls 经 443 正常 | 恢复 /root/docker-compose.p2.bak 后 docker compose up -d |
| 16:27 | nginx 日志落宿主机 | /srv/harbor/logs/nginx/{access,error}.log 生成；error.log 出现 limiting requests；docker logs 不再含 nginx 访问日志 | compose 移除 ../../logs/nginx 挂载后重建 |
| 16:28 | fail2ban 扩展 | 3 jail：sshd / recidive(1w/1d/3) / nginx-limit-req(1h/1m/20)；nginx-limit-req 过滤器对 error.log 匹配 37/37 | 删除 /etc/fail2ban/jail.d/harbor.local + reload |
| 16:28 | logrotate | /etc/logrotate.d/harbor-nginx：daily×14 + nginx -s reopen（dry-run OK） | 删除该文件 |

> 限速复测：300 并发 → 263×200 / 37×429。fail2ban nginx jail 对 127.0.0.1/8 与 `<VPS1_IP>`（本机 Clash 出口）按 ignoreip 不计数，仅对外部真实 IP 生效。

## 10. VPS2 外部拨测（Uptime Kuma）部署记录（2026-12-06）

| 时间 (UTC+8) | 变更 | 回执要点 | 回滚 |
| :----------- | :--- | :------- | :--- |
| 2026-12-06 22:48 | VPS2（Ubuntu 24.04）安装 `docker.io` + `docker-compose-v2`，部署 `louislam/uptime-kuma:1` 于 `/opt/uptime-kuma/docker-compose.yml`（仅绑定 `127.0.0.1:3001:3001`，`memory: 256M` 上限，`json-file` 轮转 `10m×3`） | 容器 `Up` 且 `http://127.0.0.1:3001/` 返回 HTTP 200；VPS2 实测外网访问 `https://xn--my-qc1d4t.world/`、`/cv`、`https://art.xn--my-qc1d4t.world/api/v1/public/artworks`、`https://space.xn--my-qc1d4t.world/` 均返回 HTTP 200；待主人通过 `ssh -N -L 3001:127.0.0.1:3001 vps2` 访问本机 `http://127.0.0.1:3001` 初始化管理员、配置告警渠道及 4 条监控（含 `/readyz` Push URL 后在 VPS1 启用定时上报） | `cd /opt/uptime-kuma && sudo docker compose down` |

## 11. VPS1 依赖升级上线记录（2026-12-07）

| 时间 (UTC+8) | 变更内容 | 执行命令 | 回执要点 | 回滚方式 |
| :----------- | :------- | :------- | :------- | :------- |
| 2026-12-07 00:03–00:04 | VPS1 `/srv/harbor` 同步至 `54718d7`（含 PR #13/#14/#15/#19/#20/#22），重建部署 `harbor-web:m2`（Vite 8.4.1 / React Router 8.5.3 / TypeScript 7.0.2） | `git -C /srv/harbor pull --ff-only`；`docker tag harbor-web:m2 harbor-web:rollback-20261207`；`docker compose -f /srv/harbor/deploy/compose/docker-compose.yml --env-file /srv/harbor/deploy/compose/.env build harbor-web`；`docker compose ... up -d --no-deps --force-recreate harbor-web` | `harbor-web:m2` 构建 922ms（`found 0 vulnerabilities`），重建后 `healthy`；`127.0.0.1:8081/healthz` 200；VPS2 实测四域 5 端点全 200 且首页已返回 `assets/main-C511N0lJ.js` | `docker tag harbor-web:rollback-20261207 harbor-web:m2 && docker compose -f /srv/harbor/deploy/compose/docker-compose.yml --env-file /srv/harbor/deploy/compose/.env up -d --no-deps --force-recreate harbor-web` |
| 2026-12-07 00:05–00:09 | VPS1 重建部署 `harbor-api:m2`（PR #14 Go 依赖升级：`gin v1.12.0`、`pgx/v5 v5.13.0`、`quic-go v0.59.1` 等） | `docker tag harbor-api:m2 harbor-api:rollback-20261207`；`docker compose -f /srv/harbor/deploy/compose/docker-compose.yml --env-file /srv/harbor/deploy/compose/.env build harbor-api`；`docker compose ... up -d --no-deps --force-recreate harbor-api` | `harbor-api:m2` 重建后 `healthy`；`127.0.0.1:18080/readyz` 200 `{"status":"ready"}`；`harbor-readyz-push.timer` 心跳正常；VPS2 实测四域 5 端点全 200 且 `/api/v1/public/artworks` JSON 正常 | `docker tag harbor-api:rollback-20261207 harbor-api:m2 && docker compose -f /srv/harbor/deploy/compose/docker-compose.yml --env-file /srv/harbor/deploy/compose/.env up -d --no-deps --force-recreate harbor-api` |
