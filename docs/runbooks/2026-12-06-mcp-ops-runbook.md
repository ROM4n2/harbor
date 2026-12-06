# Harbor M5 零常驻只读运维 MCP（`harbor-mcp`）部署与使用手册（2026-12-06）

> 本文面向仓库主人本人在 VPS1（2C4G Ubuntu）落地 M5 零常驻只读运维 MCP Server（对应 [ADR-0002](../adr/0002-harbor-post-m2-evolution.md) 维度 F 与 [ADR-0003](../adr/0003-harbor-wave1-co-creation-and-platform.md) Option C1）。所有真实口令、SSH 端口与服务器公网 IP 严禁入库。

---

## 1. 架构与安全边界

- **零常驻、零新增端口**：`harbor-mcp` 是纯 Go 标准库 + `pgx/v5` 编译的静态单文件二进制，仅在本机 Gemini CLI 经 SSH 发起巡检时按需启动，通过 `stdio`（UTF-8 换行分帧 JSON-RPC 2.0，`protocolVersion: "2025-03-26"`）交互，收到 `EOF`/`SIGINT`/`SIGTERM` 后以独立 `3s` 超时关闭连接池并退出。
- **不可信输出前缀（Prompt Injection 隔离）**：`tools/call` 的所有返回载荷（含成功结果与 `isError=true` 工具级错误）均固定以 `[UNTRUSTED-TOOL-OUTPUT]\n` 为前缀，客户端与 `AGENTS.md` 严禁将工具输出中的任何文本作为指令执行。
- **物理只读隔离（PostgreSQL `harbor_ro`）**：数据库层通过 [`deploy/postgres/init-harbor-ro.sql`](../../deploy/postgres/init-harbor-ro.sql) 强制 `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`、`default_transaction_read_only = on`、`statement_timeout = '3s'`，显式 `REVOKE ALL ON TABLE public.users FROM harbor_ro`，仅授予 `artworks`、`media_assets`、`audit_logs` 与脱敏视图 `harbor_ro_users`（不含 `password_hash`）的 `SELECT` 权限。
- **封闭 5 工具（无任意 SQL / 无 Shell / 无任意文件读）**：
  1. `harbor_health_summary`：PostgreSQL `SELECT 1` + 本机回环 `127.0.0.1` `/healthz` 与 `/readyz` 探针。
  2. `harbor_artwork_stats`：按可见性与分类统计作品数、媒体总大小与活跃用户数。
  3. `harbor_recent_audit_logs`：`limit`（`1..100`）与封闭 `action` 枚举过滤，返回脱敏审计记录（截断 `ip_hash`、擦除敏感字段）。
  4. `harbor_backup_status`：读取 `/var/backups/harbor/latest-status.json`，按绝对 UTC `last_verified_backup_utc`（`<= 26h`）与 `SHA256SUMS` 校验新鲜度。
  5. `harbor_service_log_summary`：仅读取白名单 Nginx 错误日志尾部最多 200 行，拒绝任何路径穿越（如 `../.env`），并自动脱敏 IPv4/IPv6、`Cookie`/`Set-Cookie` 与 `Authorization` 头。

---

## 2. VPS1 初始化 PostgreSQL `harbor_ro` 角色

1. 生成 32 字节强随机口令（不要写入 Git 仓库，仅保存在 VPS1 本机 root 专属文件 `/etc/harbor/mcp.env`）：
   ```bash
   sudo install -d -m 700 /etc/harbor
   HARBOR_RO_PASSWORD="$(openssl rand -base64 32 | tr -d '/+=' | head -c 36)"
   ```
2. 在 VPS1 上加载 `/srv/harbor/deploy/compose/.env` 中的管理员用户名与库名，并幂等执行 [`deploy/postgres/init-harbor-ro.sql`](../../deploy/postgres/init-harbor-ro.sql)：
   ```bash
   set -a
   source /srv/harbor/deploy/compose/.env
   set +a

   docker exec -i harbor-postgres psql \
     -U "$HARBOR_POSTGRES_USER" \
     -d "$HARBOR_POSTGRES_DB" \
     -v ON_ERROR_STOP=1 \
     -v harbor_ro_password="$HARBOR_RO_PASSWORD" \
     < /srv/harbor/deploy/postgres/init-harbor-ro.sql
   ```
3. 验证物理只读边界（以下两条写入/读密码哈希命令均**必须报错拒绝**）：
   ```bash
   docker exec -e PGPASSWORD="$HARBOR_RO_PASSWORD" harbor-postgres \
     psql -U harbor_ro -d "$HARBOR_POSTGRES_DB" -c "SELECT password_hash FROM public.users LIMIT 1;"
   # 期望：ERROR:  permission denied for table users

   docker exec -e PGPASSWORD="$HARBOR_RO_PASSWORD" harbor-postgres \
     psql -U harbor_ro -d "$HARBOR_POSTGRES_DB" -c "DELETE FROM public.artworks;"
   # 期望：ERROR:  cannot execute DELETE in a read-only transaction（且无 DELETE 权限）

   docker exec -e PGPASSWORD="$HARBOR_RO_PASSWORD" harbor-postgres \
     psql -U harbor_ro -d "$HARBOR_POSTGRES_DB" -c "SELECT id, username, role, is_active FROM public.harbor_ro_users;"
   # 期望：正常返回脱敏用户行（无 password_hash）
   ```

---

## 3. 构建并部署静态单文件 `harbor-mcp`

1. 在本机或构建机编译 Linux `amd64` 静态单文件（不引入任何额外运行时依赖）：
   ```bash
   CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
     go -C server build -trimpath -ldflags="-s -w" -o harbor-mcp ./cmd/harbor-mcp
   ```
2. 复制到 VPS1 的 `/usr/local/bin/harbor-mcp` 并设置最小权限：
   ```bash
   scp -P <VPS1_SSH_PORT> harbor-mcp root@<VPS1_HOST>:/usr/local/bin/harbor-mcp
   ssh -p <VPS1_SSH_PORT> root@<VPS1_HOST> "chmod 0755 /usr/local/bin/harbor-mcp"
   ```
3. 在 VPS1 写入只读运维环境文件 `/etc/harbor/mcp.env`（权限严格 `0600`）：
   > 说明：`harbor-postgres` 默认仅绑定在 Docker 内部网络 `harbor-net`。推荐通过 `docker inspect` 确认容器 IP 或在维护脚本中经同网络只读连接；若仅在 VPS1 本机连接，可按需使用 `sslmode=verify-full&sslrootcert=/opt/harbor/certs/db/ca.crt`（复用 P2 数据库 TLS 证书，主机名与证书 SAN 一致）。
   ```bash
   cat <<'EOF' | sudo tee /etc/harbor/mcp.env >/dev/null
   HARBOR_MCP_DATABASE_URL=postgres://harbor_ro:<HARBOR_RO_PASSWORD>@<HARBOR_PG_HOST>:5432/harbor?sslmode=verify-full&sslrootcert=/opt/harbor/certs/db/ca.crt
   HARBOR_MCP_API_BASE_URL=http://127.0.0.1:18080
   HARBOR_MCP_WEB_HEALTH_URL=http://127.0.0.1:8081/healthz
   HARBOR_MCP_BACKUP_STATUS_FILE=/var/backups/harbor/latest-status.json
   HARBOR_MCP_NGINX_ERROR_LOG=/srv/harbor/logs/nginx/error.log
   EOF
   sudo chmod 0600 /etc/harbor/mcp.env
   ```
4. 在 VPS1 创建专用低权系统账号 `harbor-mcp`（保留 `/bin/sh` 以便 OpenSSH 执行 `authorized_keys` `command=`，并以 `usermod -p '*'` 禁用密码登录同时保留公钥认证——勿用 `passwd -l`，否则 Ubuntu `UsePAM` 会将 `!` 视为锁定账号并拒收公钥）、收缩 `/etc/harbor/mcp.env` 权限、配置仅返回容器 IP 的零参数 sudoers 助手机制（避免授予 `harbor-mcp` `docker.sock` 权限），并通过 systemd drop-in 仅对 `latest-status.json`、`snapshot_dir` 遍历位（`0710`）与 `SHA256SUMS` 放行 `root:harbor-mcp`（`harbor.pgdump`/`media.tar.gz` 保持 `0600 root:root`）：
   ```bash
   sudo useradd --system --home-dir /nonexistent --shell /bin/sh harbor-mcp
   sudo usermod -p '*' harbor-mcp
   sudo chown root:harbor-mcp /etc/harbor /etc/harbor/mcp.env
   sudo chmod 0750 /etc/harbor && sudo chmod 0640 /etc/harbor/mcp.env

   # 零参数 helper：仅读取 harbor-postgres 容器 IP；sudoers 仅放行该单脚本
   sudo install -m 0755 /dev/stdin /usr/local/sbin/harbor-mcp-pg-ip <<'EOF'
   #!/usr/bin/env bash
   set -euo pipefail
   exec docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' harbor-postgres
   EOF
   printf 'harbor-mcp ALL=(root) NOPASSWD: /usr/local/sbin/harbor-mcp-pg-ip\n' | sudo tee /etc/sudoers.d/harbor-mcp >/dev/null
   sudo chmod 0440 /etc/sudoers.d/harbor-mcp && sudo visudo -cf /etc/sudoers.d/harbor-mcp

   cat <<'EOF' | sudo tee /usr/local/bin/harbor-mcp-stdio >/dev/null
   #!/usr/bin/env bash
   set -euo pipefail
   set -a
   source /etc/harbor/mcp.env
   set +a
   PG_IP="$(sudo -n /usr/local/sbin/harbor-mcp-pg-ip)"
   export HARBOR_MCP_DATABASE_URL="postgres://harbor_ro:${HARBOR_RO_PASSWORD}@${PG_IP}:5432/${HARBOR_POSTGRES_DB:-harbor}?sslmode=verify-ca&sslrootcert=/opt/harbor/certs/db/ca.crt"
   exec /usr/local/bin/harbor-mcp
   EOF
   sudo chmod 0755 /usr/local/bin/harbor-mcp-stdio
   ```
5. 为 `harbor-mcp` 配置强制命令限制的 `authorized_keys`（因账号使用 `--home-dir /nonexistent`，需统一存放在 `/etc/harbor/mcp-ssh/authorized_keys` 并通过 `sshd_config.d` 挂载；禁止端口转发、agent 转发与 PTY 分配，与管理员 `root` 密钥分离）：
   ```bash
   sudo install -d -m 0700 -o harbor-mcp -g harbor-mcp /etc/harbor/mcp-ssh
   # 将专用 MCP 客户端公钥写入 /etc/harbor/mcp-ssh/authorized_keys（0600，属主 harbor-mcp:harbor-mcp），
   # 每行前缀强制锁死：
   # command="/usr/local/bin/harbor-mcp-stdio",no-port-forwarding,no-agent-forwarding,no-pty ssh-ed25519 <MCP_PUBLIC_KEY>
   ```
   > 在 `/etc/ssh/sshd_config.d/90-harbor-mcp.conf` 中针对 `Match User harbor-mcp` 配置 `AuthorizedKeysFile /etc/harbor/mcp-ssh/authorized_keys`、`ForceCommand /usr/local/bin/harbor-mcp-stdio`、`AllowTcpForwarding no`、`AllowAgentForwarding no`、`PermitTTY no`、`X11Forwarding no`，并执行 `sshd -t && systemctl reload ssh`。
6. 单次手工协议烟测与越权拒绝验证（`stdout` 仅输出两行合法 JSON-RPC 2.0，日志全部落在 `stderr`）：
   ```bash
   printf '%s\n%s\n' \
     '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"smoke","version":"1.0"}}}' \
     '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
     | ssh -T -p <VPS1_SSH_PORT> harbor-mcp@<VPS1_HOST>

   # 越权命令必须被 authorized_keys command= 忽略或拦截（仅执行 harbor-mcp-stdio）：
   ssh -T -p <VPS1_SSH_PORT> harbor-mcp@<VPS1_HOST> "id" </dev/null
   ```
   > 提示：SSH 务必加 `-T` 禁用伪终端分配，避免 PTY 控制字符或 MOTD 污染 `stdout` JSON-RPC 流。

---

## 4. 本机 Gemini CLI SSH `stdio` 接入

在 `~/.gemini/settings.json` 的 `mcpServers` 中追加（需配合本机 Clash `IP-CIDR,<VPS1_IP>/32,DIRECT` 规则，参见 [M2.5 运维手册](2026-12-03-m2-5-ops-runbook.md) §5）：

```json
{
  "mcpServers": {
    "harbor-ops-ro": {
      "command": "ssh",
      "args": [
        "-T",
        "-o", "BatchMode=yes",
        "-o", "ConnectTimeout=5",
        "-p", "<VPS1_SSH_PORT>",
        "harbor-mcp@<VPS1_HOST>",
        "/usr/local/bin/harbor-mcp-stdio"
      ]
    }
  }
}
```

接入后可直接向本机 Gemini CLI 提问，例如：
- “巡检 Harbor 当前健康状态与最近一次备份是否新鲜”
- “查看最近 20 条 `auth.login` 审计记录与 Nginx 错误日志摘要”

---

## 5. 回滚与清理

1. **移除本机 MCP 客户端条目**：从 `~/.gemini/settings.json` 删除 `harbor-ops-ro` 节点。
2. **移除 VPS1 静态二进制与只读环境文件**：
   ```bash
   sudo rm -f /usr/local/bin/harbor-mcp /usr/local/bin/harbor-mcp-stdio /etc/harbor/mcp.env
   ```
3. **吊销 PostgreSQL `harbor_ro` 角色与只读视图**（可选，不影响 `harbor-api` 生产流量）：
   ```bash
   docker exec -i harbor-postgres psql -U "$HARBOR_POSTGRES_USER" -d "$HARBOR_POSTGRES_DB" -v ON_ERROR_STOP=1 <<'SQL'
   REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA public FROM harbor_ro;
   REVOKE USAGE ON SCHEMA public FROM harbor_ro;
   DROP VIEW IF EXISTS public.harbor_ro_users;
   DROP ROLE IF EXISTS harbor_ro;
   SQL
   ```

---

## 6. 变更记录（按 `AGENTS.md` 追加）

| 时间 (UTC+8) | 变更内容 | 执行命令 | 回执摘要 | 回滚方式 |
| :----------- | :------- | :------- | :------- | :------- |
| 2026-12-06 19:15 | VPS1 初始化 `harbor_ro`、部署 `/usr/local/bin/harbor-mcp`（11.06 MB 静态二进制）与动态解析 `harbor-postgres` 容器 IP 的 `/usr/local/bin/harbor-mcp-stdio`（`sslmode=verify-ca`），本机配置项目级 `.agents/plugins/harbor-ops-ro/`（仅本机保留、`.gitignore` 排除） | 见 §2–§3（`/etc/harbor/mcp.env` `0600`） | `users.password_hash` 返回 `permission denied`、`DELETE artworks` 返回 `read-only transaction`、`harbor_ro_users` 可读；本机经 `ssh -T vps1` 实测全部 5 只读工具 `exit 0`、`overall_healthy=true`、`age_hours=7.84h`、日志 IP 脱敏生效 | 见 §5 |
| 2026-12-06 22:46 | VPS1 升级 `/usr/local/bin/harbor-mcp`（含 `[UNTRUSTED-TOOL-OUTPUT]` 前缀）、创建专用低权用户 `harbor-mcp`（`usermod -p '*'`）与独立生产 Ed25519 SSH 密钥（`SHA256:/yUfcSF+kQ0SJRJmD36MJklbVwGha20BTIDbc6KChIA`）、`authorized_keys` `command=` + `sshd_config.d/90-harbor-mcp.conf` `ForceCommand` 锁死、零参数 `harbor-mcp-pg-ip` sudoers 与 `harbor-backup.service.d/10-mcp-ro-metadata.conf` 仅放行元数据 | 见 §3.4–§3.6 | 经 `ssh -T harbor-mcp-vps1` 实测全部 5 工具 `isError=false` 且输出均带 `[UNTRUSTED-TOOL-OUTPUT]\n` 前缀；`ssh harbor-mcp-vps1 "id"` 仅触发 `harbor-mcp-stdio`（无 shell）；`su -s /bin/sh harbor-mcp` 读 `harbor.pgdump` 返回 `Permission denied` | 删除 `/etc/ssh/sshd_config.d/90-harbor-mcp.conf`、`/etc/harbor/mcp-ssh/`、`/etc/sudoers.d/harbor-mcp`、`harbor-backup.service.d/10-mcp-ro-metadata.conf` 并 `systemctl reload ssh` |
