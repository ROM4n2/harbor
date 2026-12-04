# 事故复盘：P2 安全加固上线导致 Web 入口中断（2026-12-04）

> 类型：变更引入的生产中断（非数据事故，无数据丢失）
> 严重度：入口完全不可用约 8–10 分钟；期间首页、`art.*`、`space.*` 全部返回连接失败
> 影响范围：`<HARBOR_DOMAIN>` 及两个子域；API 与数据库未受影响
> 处置：逐个修复运行时前提后恢复；事后新增 2 道门禁（见第 6 节）

---

## 1. 摘要

`#7` 把 `harbor-web` 从 root 改为非 root（`USER nginx`，uid 101）并加 `cap_drop: ALL`。该改动在 CI 全绿、`docker compose config -q` 通过的情况下合并上线，随后容器连续 5 次启动失败。

本质：**非 root 化不是一次代码改动，而是一次运行时前提的迁移**。改动本身只有两行（`USER nginx`、`cap_drop`），但它隐含要求 5 项环境条件同时成立：镜像内目录属主、宿主挂载文件权限、宿主目录的可进入性、软链真实目标属主、宿主内核低端口策略。这 5 项里没有任何一项出现在 diff 中，也没有任何一道门禁检查它们。

## 2. 时间线（估算，取自容器状态与镜像构建时间）

| 时刻（UTC+8 估） | 事件 |
|---|---|
| 08:27 | 旧版 `harbor-web`（root）启动，正常服务 |
| 11:02 | `#6` 合并（P1 IDOR + P3） |
| 11:21 | `#7` 合并（P2 十二项加固） |
| 11:2x | 服务器拉代码，重建 `harbor-postgres`（`ssl=on`）、`harbor-redis`、`harbor-api`（`verify-full`） |
| 11:2x | 验证 DB TLS 时首轮失败：`server does not support SSL, but SSL was required` |
| 11:3x | `--force-recreate harbor-web`：旧容器被 SIGKILL（`exit=137`），新容器进入 restart 循环 |
| 11:3x–11:4x | **入口不可用**（`ss` 无 443/80 监听），外部无告警，靠人工发现 |
| 11:48 | 修复后的镜像构建完成 |
| 11:5x | 又经 2 轮权限修复后容器 `Up (healthy)` |
| 12:0x | 全量验收通过（`readyz=200`、`HTTP/2 200`、TLS 1.2 + 指定 cipher） |

## 3. 五个阻塞点（按暴露顺序）

### 3.1 `server does not support SSL, but SSL was required`

现象：`psql` 用 `sslmode=verify-full` 连接自建库失败。

根因：`ssl=on` 与证书挂载属于 `#7` 的 compose 变更，当时**尚未合并**，但部署步骤按“已合并”写。判断失误来源：阅读了未合并分支的工作区文件，当作远端 master 的事实。

处置：先用一次性容器 `pg-tls-drill` 旁路验证证书（不触碰现网库），确认 `t | TLSv1.3` 后再推进。

### 3.2 `conf.d is not writable` → envsubst 失败

```text
20-envsubst-on-templates.sh: ERROR: /etc/nginx/templates exists, but /etc/nginx/conf.d is not writable
```

根因：`Dockerfile.web` 转非 root 时只 chown 了 `/var/cache/nginx`、`/var/run`、`/usr/share/nginx/html`，漏了官方 entrypoint 的写入目标 `/etc/nginx/conf.d`。

性质：**纯镜像缺陷，本机 `docker run` 必现**。修复于 `#8`（`7c55f64`）。

### 3.3 `open() "/etc/nginx/nginx.conf" failed (13: Permission denied)`

根因：宿主 `/srv/harbor/deploy/nginx/nginx.conf` 为 `600 root`（12-02 的历史权限）。单文件 bind mount 保留宿主权限，非 root 读不到。

性质：宿主状态缺陷。修复：`chmod 644`（文件内仅有 nginx 指令，无密钥）。

### 3.4 `cannot load certificate ... Permission denied`

根因：`/opt/harbor/certs` 目录为 `700 root`，`fullchain.pem` 虽然 644，但 nginx 无法 traverse 父目录。

性质：宿主状态缺陷，且**判断上容易漏**——只检查了文件名/权限，没检查目录本身。

### 3.5 `open() "/var/run/nginx.pid" failed (13: Permission denied)`

根因：`/var/run` 是指向 `/run` 的软链，`chown /var/run` 只改了链接本身，真实目录 `/run` 仍属 root。

性质：**纯镜像缺陷，本机可拦**。修复于 `#8`（`a42ba25`）。

补充：`--force-recreate` 停旧容器时 SIGKILL（`exit=137`）是 nginx 长连接（`proxy_timeout 1h`）超过 10 秒宽限期的正常结果，不是崩溃原因，排查时容易误判。

## 4. 根本原因（四层）

1. **验证层级错配**：把“配置可解析”当作“运行可用”。现有 CI 全部是静态检查（YAML 解析、单测、脚本断言），没有一次 `docker build` + `docker run`。
2. **变更分类缺失**：没有“运行时身份变更”这一档，因而没有对应的合并门禁。`#7` 的 PR 描述自己写了 HITL 前置，但那是建议，不是 gate。
3. **评审层失守**：审 PR 时只做冲突模拟 + 看 CI，未逐条回答“运行时需要哪些前提”。并把未合并分支的内容当作线上事实。
4. **设计选型未评估隐含成本**：“非 root + `network_mode: host` + 监听 443”是已知困难组合（host 网络下 `ports: 443:8443` 的 docker-proxy 方案失效），应在设计阶段写明代价。

加剧因素：无 staging / 无旁路验证（DB 层做了，web/api 没做）；入口中断 8 分钟无告警。

## 5. 为什么现有门禁没拦住

| 现有门禁 | 检查内容 | 本次为何漏过 |
|---|---|---|
| `check_repo_hygiene.py` | 文件体积、行数、路径、冲突标记、AST | 与运行时权限无关 |
| `check_repo_structure.py` | 模块循环、扇出、函数长度、嵌套、克隆 | 与容器无关 |
| `verify_m1_edge.py` / `verify_m2_stack.py` | 配置文件键值、脚本契约、runbook 存在性 | 只读文本，不启动容器 |
| `go test -race` / `go vet` | Go 逻辑 | 容器层不可见 |
| `web typecheck/test/build` | 前端代码 | 与 nginx 运行无关 |
| `docker compose config -q` | YAML 插值是否合法 | **不检查镜像内权限、不检查宿主权限、不检查内核参数** |

结论：五类门禁覆盖了“代码正确性”，零覆盖“运行时前提”。本次 5 个坑全部落在后者。

## 6. 已实施的防范

### 6.1 镜像级 smoke（新增 `scripts/smoke_web_image.py`，接入 CI 独立 job）

```bash
docker build -f deploy/compose/Dockerfile.web -t harbor-web:gate .
docker run --rm --entrypoint sh harbor-web:gate -c '<断言脚本>'
```

断言内容：运行时 uid ≠ 0；`/etc/nginx/conf.d`、`/etc/nginx/templates`、`/run`、`/var/cache/nginx`、`/var/log/nginx` 五个目录必须可写；`nginx -t` 通过。

覆盖能力：本次 3.2、3.5 会在 build 后 10 秒内被拦下。

### 6.2 宿主前置体检（新增 `scripts/verify_host_prereqs.py`）

在切换前于服务器执行，按 uid/gid 逐项审计：

- `net.ipv4.ip_unprivileged_port_start` ≤ 80（否则非 root 绑不了 443）
- `/opt/harbor/certs` 对 uid 101 可 traverse；`privkey.pem` / `fullchain.pem` 可读
- `/opt/harbor/certs/db` 对 uid 70 与 100 可 traverse；`server.key` 对 70 可读；`ca.crt` 对 70、100 可读
- `deploy/nginx/nginx.conf` 与两个 template 对 101 可读
- `logs/nginx` 对 101 可写

覆盖能力：本次 3.3、3.4 与 sysctl 项会被一次性列出。

脚本带 `--self-test`（11 条纯函数断言 + 3 条 POSIX traverse 回归），CI 侧只跑自测，不接触宿主。

> 该脚本首次在真机运行时报告了 8 个 `[TRAVERSE]` 误报：判定从目标文件自身起步，把 `0640` 的私钥当成“无法进入”。实际线上服务正常（443 在跑、证书已加载），因此判定为脚本缺陷而非环境问题。已改为只检查**祖先目录**的可搜索位，并补 3 条回归用例（文件本身无 `x` 也应可达 / 属主可进入自己的 0700 目录 / 无关 uid 必须被拦）。教训：校验脚本本身也必须用真实环境跑一次，纯函数自测无法发现此类实现错误。

### 6.3 CI 模块化

原单一 job 串联 6 类检查，失败时难以定位，也阻挡并行。现拆为 5 个独立 job：

| job | 内容 | 典型耗时 |
|---|---|---|
| `repo-gates` | hygiene + structure | 秒级 |
| `contracts` | M1 edge、M2 stack、备份新鲜度自测、宿主前置逻辑自测 | 秒级 |
| `go` | `test -race` + `vet` | ~1.5 min |
| `web` | `ci` + typecheck + test + build | ~1.5 min |
| `image-smoke` | 构建镜像并断言非 root 不变量 | 2–4 min，仅当 `Dockerfile.web`/`compose`/`nginx`/`web/` 变更时触发 |

总时长由最慢 job 决定，且失败点一眼可辨。

## 7. 仍未覆盖

- 宿主状态类缺陷无法在 CI 复现（Windows/Docker Desktop 的 bind mount 权限语义与生产不同），只能靠 6.2 在切换前跑。
- 无 staging 环境，`image-smoke` 只验证镜像不变量，不验证完整 nginx 配置（模板渲染后）。
- 入口可用性仍无自动告警（8 分钟靠人工发现），比技术缺陷更紧迫的运维缺口。
- 宿主前置体检尚未纳入 CI，需要人工在服务器执行；可考虑做成 systemd oneshot 或部署脚本前置步骤。

## 8. 可复用清单（下次改运行身份时逐条对照）

1. 改动涉及 `USER` / `cap_drop` / 端口 / 挂载 / TLS 之一 → 标记为“需部署验证”，合并前必须附预演记录。
2. 镜像内所有需要写的目录是否在同一条 `RUN chown` 里？软链是否 chown 了真实目标？
3. 每个 bind mount 的**源**在宿主上的 owner/mode 是否满足目标 uid？目录本身的可 traverse 性是否检查过？
4. 监听 <1024 端口时，宿主 `ip_unprivileged_port_start` 是否已放宽？
5. 切换前是否保留旧容器（rename 而非 rm）作为 30 秒回滚路径？
6. 验证顺序是否可逆：能不能先用一次性容器旁路验证，再动生产？
7. 回滚是否仍然可行？本次的陷阱是新版强制 `verify-full`，**无法用改回 `sslmode=disable` 应急**，只能回退镜像。
