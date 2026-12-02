# Harbor M2.5 轻量生产化运维手册（2026-12-03）

> 本文面向仓库主人本人在 VPS1（2C4G Ubuntu）落地 M2.5 轻量生产化护栏（对应 [ADR-0002](adr/0002-harbor-post-m2-evolution.md) 维度 E）：定时备份与新鲜度校验、月度恢复烟测、外部拨测告警、`fail2ban` / `unattended-upgrades` 基础加固，以及本机 Clash `DIRECT` 规则。所有真实凭据、Webhook URL 与服务器 IP 严禁入库。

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

## 3. 外部 HTTP 拨测与告警

- 使用免费外部拨测服务（如 UptimeRobot / Better Stack）对以下端点配置 5 分钟级探测与邮件/Webhook 告警：
  - `https://xn--my-qc1d4t.world/` 与 `https://xn--my-qc1d4t.world/cv`（期望 HTTP `200`）
  - `https://art.xn--my-qc1d4t.world/api/v1/public/artworks`（期望 HTTP `200` 且返回 JSON）
  - VPS1 本机健康检查端点 `http://127.0.0.1:8081/healthz` 由 Compose `healthcheck` 持续自检。

## 4. 主机基础安全加固（`fail2ban` + `unattended-upgrades`）

```bash
sudo apt-get update
sudo apt-get install -y fail2ban unattended-upgrades
sudo dpkg-reconfigure --priority=low unattended-upgrades
```

- `/etc/fail2ban/jail.local` 建议仅启用 `sshd`（`bantime = 1h`、`findtime = 10m`、`maxretry = 5`），避免误封本机正常调试 IP。
- `/etc/apt/apt.conf.d/50unattended-upgrades` 仅勾选 `${distro_id}:${distro_codename}-security` 安全更新源，保持 `Automatic-Reboot "false"`，由人工择机维护重启。

## 5. 本机 Clash `DIRECT` 规则与 `setsid` 重建纪律

- 遵循 [M1 部署复盘](2026-12-02-m1-deployment-audit.md)：
  1. 本机代理客户端必须为 VPS1 公网 IP（以及管理端口）配置 `IP-CIDR,<VPS1_IP>/32,DIRECT` 规则，避免 SSH 流量经 443 自建代理回环；
  2. VPS1 上凡重建或重启 `harbor-web`（触碰 443 `stream` 入口）的命令，一律通过 `setsid bash ... >/root/harbor-up.log 2>&1 < /dev/null &` 脱离当前 SSH 会话执行。
