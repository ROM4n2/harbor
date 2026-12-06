# Harbor M4 Kubernetes（`kind` / `vps2`）演练手册（2026-12-06）

> 本文面向仓库主人本人，用于在本地 `kind` 或单节点 `vps2`（`k3s`）集群中演练 Harbor 云原生清单（[`deploy/k8s/`](../../deploy/k8s/base/kustomization.yaml)），验证非 root `PodSecurity: restricted`、零中断滚动升级（`RollingUpdate maxUnavailable: 0`）、HPA 自动扩缩容与命名空间默认拒绝 `NetworkPolicy`。
>
> **安全红线**：本仓严禁入库任何真实密码、TLS 私钥、公网 IP 或生产 `.env`。`deploy/k8s/base/secret.example.yaml` 仅为占位模板且未纳入 `kustomization.yaml`，所有 Secret 均须在集群侧带外创建。沿用 [ADR-0003](../adr/0003-harbor-wave1-co-creation-and-platform.md) 约束，Wave 1 演练使用单节点本地 `ReadWriteOnce` PVC，不引入外部对象存储。

---

## 1. 清单拓扑与静态门禁

```text
deploy/k8s/
├── base/
│   ├── kustomization.yaml     # 引用下方资源（显式排除 secret.example.yaml）
│   ├── namespace.yaml         # harbor 命名空间（PodSecurity enforce=restricted）
│   ├── configmap.yaml         # harbor-config（对齐 .env.example）+ harbor-web-nginx（三域隔离）
│   ├── secret.example.yaml    # 仅占位模板（严禁填入真凭据或纳入 kustomization）
│   ├── pvc.yaml               # harbor-pgdata (5Gi RWO) + harbor-media (10Gi RWO)
│   ├── postgres.yaml          # StatefulSet (UID 70) + TLS + pg_isready 探针
│   ├── redis.yaml             # Deployment (UID 999) + umask 077 /tmp/redis.conf
│   ├── api.yaml               # Deployment (UID 100/GID 101/fsGroup 101, replicas=2, maxUnavailable=0)
│   ├── web.yaml               # Deployment (UID 101/GID 101, :8080 业务 + :8081 /healthz)
│   ├── ingress.yaml           # apex / art. / space. 路由与安全注解
│   ├── networkpolicy.yaml     # default-deny-ingress + 最小权限四条白名单
│   └── hpa.yaml               # autoscaling/v2 HPA（harbor-api 2-4 副本）
└── overlays/
    ├── kind/                  # 本地开发机裁剪（1 副本、低配额、IfNotPresent、*.harbor.localtest.me）
    └── vps2/                  # 单节点 k3s 演练配额（local-path PVC、占位域名）
```

### 1.1 上集群前必跑静态校验

```bash
python3 scripts/verify_k8s_manifests.py --self-test
python3 scripts/verify_k8s_manifests.py
kubectl kustomize deploy/k8s/base >/dev/null
kubectl kustomize deploy/k8s/overlays/kind >/dev/null
kubectl kustomize deploy/k8s/overlays/vps2 >/dev/null
```

> Windows PowerShell 环境下将 `python3` 替换为 `python`。

---

## 2. 本地 `kind` 演练流程

### 2.1 创建集群并安装 Ingress / Metrics Server

```bash
# 1. 创建单节点 kind 集群（映射 80/443 用于本地 Ingress）
cat <<'EOF' | kind create cluster --name harbor-drill --config=-
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
  - role: control-plane
    extraPortMappings:
      - containerPort: 80
        hostPort: 8080
        protocol: TCP
      - containerPort: 443
        hostPort: 8443
        protocol: TCP
EOF

# 2. 安装 ingress-nginx（kind 官方清单）与 metrics-server（验证 HPA）
kubectl apply -f https://raw.githubusercontent.com/kubernetes/ingress-nginx/main/deploy/static/provider/kind/deploy.yaml
kubectl -n ingress-nginx wait --for=condition=ready pod -l app.kubernetes.io/component=controller --timeout=180s
```

### 2.2 构建并导入本地镜像

```bash
docker build -f deploy/compose/Dockerfile.api -t harbor-api:m2 .
docker build -f deploy/compose/Dockerfile.web -t harbor-web:m2 .
kind load docker-image harbor-api:m2 harbor-web:m2 --name harbor-drill
```

### 2.3 带外生成演练凭据与自签 TLS 证书（不入库）

```bash
kubectl apply -f deploy/k8s/base/namespace.yaml

# 生成临时目录存放演练用自签证书（严禁放在仓库目录内）
TMP_CERTS=$(mktemp -d)
openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
  -keyout "$TMP_CERTS/ca.key" -out "$TMP_CERTS/ca.crt" \
  -subj "/CN=harbor-drill-ca"

openssl req -newkey rsa:2048 -nodes \
  -keyout "$TMP_CERTS/server.key" -out "$TMP_CERTS/server.csr" \
  -subj "/CN=harbor-postgres" \
  -addext "subjectAltName=DNS:harbor-postgres,DNS:harbor-postgres.harbor.svc.cluster.local"

openssl x509 -req -in "$TMP_CERTS/server.csr" \
  -CA "$TMP_CERTS/ca.crt" -CAkey "$TMP_CERTS/ca.key" -CAcreateserial \
  -out "$TMP_CERTS/server.crt" -days 7 \
  -copy_extensions copy

kubectl -n harbor create secret generic harbor-db-tls \
  --from-file=ca.crt="$TMP_CERTS/ca.crt" \
  --from-file=server.crt="$TMP_CERTS/server.crt" \
  --from-file=server.key="$TMP_CERTS/server.key"

# 为 Ingress 创建演练用占位 TLS 证书
openssl req -x509 -newkey rsa:2048 -nodes -days 7 \
  -keyout "$TMP_CERTS/tls.key" -out "$TMP_CERTS/tls.crt" \
  -subj "/CN=harbor.localtest.me" \
  -addext "subjectAltName=DNS:harbor.localtest.me,DNS:art.harbor.localtest.me,DNS:space.harbor.localtest.me"

kubectl -n harbor create secret tls harbor-kind-tls-placeholder \
  --cert="$TMP_CERTS/tls.crt" --key="$TMP_CERTS/tls.key"

# 生成高熵随机演练口令并创建 harbor-secrets
PG_PASS=$(openssl rand -hex 24)
REDIS_PASS=$(openssl rand -hex 24)
SESS_SECRET=$(openssl rand -hex 32)
kubectl -n harbor create secret generic harbor-secrets \
  --from-literal=HARBOR_POSTGRES_PASSWORD="$PG_PASS" \
  --from-literal=HARBOR_REDIS_PASSWORD="$REDIS_PASS" \
  --from-literal=HARBOR_SESSION_SECRET="$SESS_SECRET" \
  --from-literal=HARBOR_DATABASE_URL="postgres://harbor:${PG_PASS}@harbor-postgres:5432/harbor?sslmode=verify-full&sslrootcert=/etc/harbor/certs/ca.crt"

rm -rf "$TMP_CERTS"
```

### 2.4 Dry-Run 与部署

```bash
kubectl apply --dry-run=client -k deploy/k8s/overlays/kind
kubectl apply -k deploy/k8s/overlays/kind
```

---

## 3. VPS2 单节点 `k3s` 演练流程

> 所有操作由仓库主人本人在 VPS2 手动执行；严禁将 VPS2 公网 IP、真实域名或真实凭据提交至本仓。

1. **安装单节点 `k3s`**（推荐保留 `local-path` 存储类；若使用 `ingress-nginx` 可加 `--disable traefik`）：
   ```bash
   curl -sfL https://get.k3s.io | INSTALL_K3S_EXEC="--disable traefik" sh -
   export KUBECONFIG=/etc/rancher/k3s/k3s.yaml
   kubectl get nodes
   ```
2. **确认网络策略引擎与 Ingress 控制器就绪**：
   - `k3s` 默认启用 `kube-router`（支持 `NetworkPolicy`）；若改用 Cilium/Calico 请先确认 CNI 健康。
   - 若保留内置 Traefik，可在本地未跟踪的补丁中将 `harbor-ingress` 的 `ingressClassName` 改为 `traefik`（`allow-ingress-to-web` 已同时放行 `ingress-nginx` 与 `kube-system` 命名空间）。
3. **带外准备 `harbor-db-tls`、`harbor-vps2-tls-placeholder` 与 `harbor-secrets`**（同 §2.3，切勿修改并提交 `secret.example.yaml`）。
4. **导入构建好的镜像至 containerd（或推送至私有镜像仓库）**：
   ```bash
   docker save harbor-api:m2 harbor-web:m2 | sudo k3s ctr images import -
   ```
5. **预演并部署 `vps2` overlay**：
   ```bash
   kubectl apply --dry-run=client -k deploy/k8s/overlays/vps2
   kubectl apply -k deploy/k8s/overlays/vps2
   ```

---

## 4. 演练验收检查清单

### 4.1 Rollout 与探针状态

```bash
kubectl -n harbor rollout status statefulset/harbor-postgres --timeout=180s
kubectl -n harbor rollout status deployment/harbor-redis --timeout=120s
kubectl -n harbor rollout status deployment/harbor-api --timeout=180s
kubectl -n harbor rollout status deployment/harbor-web --timeout=120s
kubectl -n harbor get pods,svc,pvc,ingress,hpa,networkpolicy -o wide
```

### 4.2 非 root 与最小权限核验

```bash
kubectl -n harbor exec deploy/harbor-api -- id
# 期望: uid=100(harbor) gid=101(harbor)
kubectl -n harbor exec deploy/harbor-web -- id
# 期望: uid=101(nginx) gid=101(nginx)
kubectl -n harbor exec statefulset/harbor-postgres -- id
# 期望: uid=70(postgres) gid=70(postgres)
kubectl -n harbor exec deploy/harbor-redis -- id
# 期望: uid=999(redis) gid=999(redis)
```

### 4.3 零中断滚动升级演练（`maxUnavailable: 0`）

```bash
# 仅在副本数 >= 2（vps2 或将 kind 临时扩至 2）时观察无中断切换
kubectl -n harbor set env deployment/harbor-api DRILL_ROLLOUT_TS="$(date -u +%s)"
kubectl -n harbor rollout status deployment/harbor-api --watch
kubectl -n harbor rollout history deployment/harbor-api
```

### 4.4 `NetworkPolicy` 默认拒绝隔离核验

```bash
# 1. 启动一个无匹配标签的临时探针 Pod，验证无法直连 postgres / redis / api
kubectl -n harbor run netpol-probe --rm -it --restart=Never \
  --image=busybox:1.36 --overrides='{"spec":{"securityContext":{"runAsNonRoot":true,"runAsUser":1000,"seccompProfile":{"type":"RuntimeDefault"}},"containers":[{"name":"netpol-probe","image":"busybox:1.36","command":["sh","-c","nc -zv -w 3 harbor-postgres 5432 || echo BLOCKED_PG; nc -zv -w 3 harbor-redis 6379 || echo BLOCKED_REDIS; nc -zv -w 3 harbor-api 8080 || echo BLOCKED_API"],"securityContext":{"allowPrivilegeEscalation":false,"capabilities":{"drop":["ALL"]}}}]}}'
# 期望输出: BLOCKED_PG / BLOCKED_REDIS / BLOCKED_API（前提：集群 CNI 支持 NetworkPolicy）

# 2. 验证 harbor-web -> harbor-api /healthz 放行
kubectl -n harbor exec deploy/harbor-web -- wget -q -O - http://harbor-api:8080/healthz
```

### 4.5 HPA 状态核验

```bash
kubectl -n harbor get hpa harbor-api
kubectl -n harbor describe hpa harbor-api
```

### 4.6 三域路由与健康端点核验（`kind` 示例）

```bash
curl -fsS -H "Host: harbor.localtest.me" http://127.0.0.1:8080/ | head -n 5
curl -fsS -H "Host: art.harbor.localtest.me" http://127.0.0.1:8080/api/v1/public/artworks
curl -fsS -H "Host: space.harbor.localtest.me" http://127.0.0.1:8080/ | head -n 5
```

---

## 5. 回滚与彻底清理

### 5.1 单次滚动升级回滚

```bash
kubectl -n harbor rollout undo deployment/harbor-api
kubectl -n harbor rollout undo deployment/harbor-web
kubectl -n harbor rollout status deployment/harbor-api
kubectl -n harbor rollout status deployment/harbor-web
```

### 5.2 演练资源与集群彻底销毁

```bash
# 清理 kind overlay（或将 kind 替换为 vps2）
kubectl delete -k deploy/k8s/overlays/kind --ignore-not-found
kubectl -n harbor delete secret harbor-secrets harbor-db-tls harbor-kind-tls-placeholder --ignore-not-found
kubectl delete namespace harbor --ignore-not-found

# 销毁本地 kind 集群
kind delete cluster --name harbor-drill

# 如需彻底卸载 VPS2 上的 k3s（危险操作，确认无其他业务再执行）
# sudo /usr/local/bin/k3s-uninstall.sh
```

---

## 6. 演练变更记录（按 `AGENTS.md` 追加）

| 时间 (UTC+8) | 演练环境 | 执行命令 | 回执摘要 | 回滚/清理方式 |
| :----------- | :------- | :------- | :------- | :------------ |
| _待实机演练后追加_ | `kind` / `vps2` | — | — | `kubectl delete -k ...` / `kind delete cluster` |
