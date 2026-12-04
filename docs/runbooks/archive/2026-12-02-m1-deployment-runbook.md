# Harbor M1 部署与 1 分钟回滚手册（2026-12-02）

> **执行边界**：本手册由仓库主人本人在 VPS1（2C4G Ubuntu）与阿里云 DNS 控制台执行；本仓不存放任何真实 IP、密码、私钥或证书。

---

## 1. 上线前准备（DNS 与泛域名证书）

1. **阿里云 DNS 解析**：
   - 添加 `@`、`art`、`space` 三条 `A` 记录指向 VPS1 公网 IP（TTL 600s）。
2. **签发泛域名 TLS 证书（DNS-01）**：
   - 使用 `acme.sh` 或 `certbot` 申请覆盖 `xn--my-qc1d4t.world` 与 `*.xn--my-qc1d4t.world` 的证书。
   - 将 `fullchain.pem` 与 `privkey.pem` 放置于宿主机固定目录（例如 `/etc/letsencrypt/live/xn--my-qc1d4t.world/`），权限设为 `600`/`644`。

---

## 2. 迁移 `anytls` 至本地回环端口并启用 443 SNI 分流

1. **查询现有 `anytls` 监听与伪装 SNI**：
   ```bash
   ss -tulnp | grep 443
   ```
2. **修改 `anytls` 服务端配置**：
   - 将 `anytls` 监听地址从 `0.0.0.0:443` 调整为 `127.0.0.1:<HARBOR_ANYTLS_PORT>`（例如 `127.0.0.1:8443`），**不重启前先确认新端口不冲突**。
   - 记录 `anytls` 客户端使用的伪装 SNI 域名，后续填入 `.env` 的 `HARBOR_PROXY_SNI`。
3. **准备本机 `.env`（绝不提交到 Git）**：
   ```bash
   cp deploy/compose/.env.example deploy/compose/.env
   # 编辑 deploy/compose/.env，填入真实的 HARBOR_PROXY_SNI、HARBOR_ANYTLS_PORT 与 HARBOR_SSL_CERT_DIR
   ```

---

## 3. 构建并启动 Harbor M1 容器

```bash
# 1. 校验 Compose 配置渲染无误
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env config -q

# 2. 先停止宿主机占用 443 的旧进程并启动新监听的 anytls（仅监听 127.0.0.1:<HARBOR_ANYTLS_PORT>）
# 3. 构建并后台启动 harbor-web（host 网络模式接管 80/443）
docker compose -f deploy/compose/docker-compose.yml --env-file deploy/compose/.env up -d --build

# 4. 在容器内检查 Nginx 配置语法
docker exec harbor-web nginx -t
```

---

## 4. 上线验收清单

1. **代理连通性**：使用 ClashVerge 测试 `RAKsmart-CN2`（443 -> SNI 分流至 `anytls`）正常连通。
2. **主域求职门面**：手机 4G/5G 或公司网络直连 `https://xn--my-qc1d4t.world`，确认绿锁 200 且 3 步内可打开项目架构详情弹窗。
3. **伴侣公开作品集**：直连 `https://art.xn--my-qc1d4t.world`，确认绿锁 200 且渲染独立设计作品集与分类筛选。
4. **私密隔离占位**：直连 `https://space.xn--my-qc1d4t.world/_private_media/test`，确认返回 404（`internal;` 生效）。

---

## 5. 1 分钟应急回滚

若 443 SNI 分流或证书出现异常，立即执行以下步骤恢复原有 `anytls` 443 服务：

```bash
# 1. 停止 harbor-web 释放 80/443
docker compose -f deploy/compose/docker-compose.yml down

# 2. 将 anytls 监听地址改回 0.0.0.0:443 并重启 anytls 服务
# 3. 验证 ss -tulnp | grep 443 恢复原状，并在 docs/ 追加变更记录
```
