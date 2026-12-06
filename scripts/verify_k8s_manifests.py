#!/usr/bin/env python3
"""Static contract validator for Harbor deploy/k8s/ Kustomize manifests.

Pure Python standard library only (no PyYAML dependency).
Validates Kustomize structure, zero leaked secrets/public IPs, non-root
securityContext hardening, probes, resource budgets, NetworkPolicy default-deny,
and HorizontalPodAutoscaler configuration.

Usage:
  python scripts/verify_k8s_manifests.py
  python scripts/verify_k8s_manifests.py --self-test
"""
from __future__ import annotations

import argparse
import ipaddress
import json
import re
import sys
import tempfile
from pathlib import Path
from typing import Any

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

ROOT = Path(__file__).resolve().parent.parent

IPV4_RE = re.compile(r"(?<![0-9.])(?:[0-9]{1,3}\.){3}[0-9]{1,3}(?![0-9.])")
PRIVATE_KEY_RE = re.compile(r"BEGIN [A-Z0-9 ]*PRIVATE KEY")
INLINE_REDIS_PASS_RE = re.compile(r"--requirepass\s+(?!['\"]?\$)\S+")

PLACEHOLDER_PREFIXES = (
    "change-me-",
    "change_me_",
    "replace-with-",
    "replace_with_",
    "example-",
    "placeholder-",
)
ALLOWED_EXACT_IPS = frozenset({"127.0.0.1", "0.0.0.0", "255.255.255.255"})
ALLOWED_NETWORKS = (
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("192.0.2.0/24"),
    ipaddress.ip_network("198.51.100.0/24"),
    ipaddress.ip_network("203.0.113.0/24"),
)
BLOCK_SCALAR_HEADERS = frozenset({"|", "|-", "|+", ">", ">-", ">+"})
WORKLOAD_KINDS = frozenset({"Deployment", "StatefulSet"})
REQUIRED_OVERLAYS = ("kind", "vps2")


def _strip_comment(line: str) -> str:
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(line):
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_double:
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            continue
        if ch == "#" and not in_single and not in_double and (idx == 0 or line[idx - 1].isspace()):
            return line[:idx].rstrip()
    return line.rstrip()


def _split_flow_items(inner: str) -> list[str]:
    items: list[str] = []
    buf: list[str] = []
    depth = 0
    quote = ""
    for ch in inner:
        if quote:
            buf.append(ch)
            quote = "" if ch == quote else quote
            continue
        if ch == "," and depth == 0:
            items.append("".join(buf).strip())
            buf = []
            continue
        if ch in ("'", '"'):
            quote = ch
        elif ch in ("[", "{"):
            depth += 1
        elif ch in ("]", "}"):
            depth -= 1
        buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        items.append(tail)
    return items


def _split_key_value(text: str) -> tuple[str, str] | None:
    in_single = False
    in_double = False
    escaped = False
    for idx, ch in enumerate(text):
        if escaped:
            escaped = False
            continue
        if ch == "\\" and in_double:
            escaped = True
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
            continue
        if ch == '"' and not in_single:
            in_double = not in_double
            continue
        if ch == ":" and not in_single and not in_double:
            after = text[idx + 1:]
            if not after or after[0].isspace():
                return _unquote_key(text[:idx].strip()), after.strip()
    return None


def _unquote_key(raw: str) -> str:
    if len(raw) >= 2 and raw[0] == raw[-1] and raw[0] in ("'", '"'):
        return raw[1:-1]
    return raw


def _parse_scalar(raw: str) -> Any:
    val = raw.strip()
    if not val or val in ("null", "Null", "NULL", "~"):
        return None
    if val in ("true", "True", "TRUE"):
        return True
    if val in ("false", "False", "FALSE"):
        return False
    if len(val) >= 2 and val[0] == '"' and val[-1] == '"':
        try:
            return json.loads(val)
        except json.JSONDecodeError:
            return val[1:-1]
    if len(val) >= 2 and val[0] == "'" and val[-1] == "'":
        return val[1:-1].replace("''", "'")
    if val.startswith("[") and val.endswith("]"):
        inner = val[1:-1].strip()
        return [_parse_scalar(item) for item in _split_flow_items(inner)] if inner else []
    if val.startswith("{") and val.endswith("}"):
        return _parse_flow_map(val[1:-1].strip())
    if re.fullmatch(r"-?[0-9]+", val):
        return int(val)
    if re.fullmatch(r"-?[0-9]+\.[0-9]+", val):
        return float(val)
    return val


def _parse_flow_map(inner: str) -> dict[str, Any]:
    if not inner:
        return {}
    result: dict[str, Any] = {}
    for entry in _split_flow_items(inner):
        pair = _split_key_value(entry)
        if pair is None:
            raise ValueError(f"Malformed flow mapping entry: {entry!r}")
        result[pair[0]] = _parse_scalar(pair[1])
    return result


class YamlParser:
    """Minimal pure-stdlib YAML parser supporting multi-doc K8s manifests."""

    def __init__(self, lines: list[str]) -> None:
        self._lines = lines
        self._pos = 0

    def _peek_next(self) -> tuple[int, int, str] | None:
        idx = self._pos
        while idx < len(self._lines):
            cleaned = _strip_comment(self._lines[idx])
            if cleaned.strip():
                indent = len(cleaned) - len(cleaned.lstrip(" "))
                return idx, indent, cleaned[indent:]
            idx += 1
        return None

    def _skip_blanks(self) -> None:
        nxt = self._peek_next()
        self._pos = len(self._lines) if nxt is None else nxt[0]

    def parse_block(self, min_indent: int) -> Any:
        nxt = self._peek_next()
        if nxt is None or nxt[1] < min_indent:
            return None
        _, indent, text = nxt
        if text == "-" or text.startswith("- "):
            return self._parse_sequence(indent)
        if _split_key_value(text) is not None:
            return self._parse_mapping(indent)
        self._pos = nxt[0] + 1
        return _parse_scalar(text)

    def _parse_block_scalar(self, parent_indent: int, header: str) -> str:
        collected: list[str] = []
        base_indent: int | None = None
        while self._pos < len(self._lines):
            raw = self._lines[self._pos]
            if not raw.strip():
                collected.append("")
                self._pos += 1
                continue
            indent = len(raw) - len(raw.lstrip(" "))
            if indent <= parent_indent:
                break
            if base_indent is None:
                base_indent = indent
            collected.append(raw[min(base_indent, indent):])
            self._pos += 1
        while collected and collected[-1] == "":
            collected.pop()
        joiner = " " if header.startswith(">") else "\n"
        return joiner.join(collected)

    def _parse_mapping_value(self, key_indent: int, rest: str) -> Any:
        if rest in BLOCK_SCALAR_HEADERS:
            return self._parse_block_scalar(key_indent, rest)
        if rest:
            return _parse_scalar(rest)
        nxt = self._peek_next()
        if nxt is None:
            return None
        _, next_indent, next_text = nxt
        if next_indent > key_indent:
            return self.parse_block(next_indent)
        if next_indent == key_indent and (next_text == "-" or next_text.startswith("- ")):
            return self._parse_sequence(next_indent)
        return None

    def _parse_mapping(self, map_indent: int, initial: dict[str, Any] | None = None) -> dict[str, Any]:
        result: dict[str, Any] = {} if initial is None else initial
        while True:
            nxt = self._peek_next()
            if nxt is None or nxt[1] != map_indent:
                break
            idx, indent, text = nxt
            if text == "-" or text.startswith("- "):
                break
            pair = _split_key_value(text)
            if pair is None:
                raise ValueError(f"Expected mapping key at line {idx + 1}: {text!r}")
            self._pos = idx + 1
            result[pair[0]] = self._parse_mapping_value(indent, pair[1])
        return result

    def _parse_sequence(self, seq_indent: int) -> list[Any]:
        items: list[Any] = []
        while True:
            nxt = self._peek_next()
            if nxt is None or nxt[1] != seq_indent:
                break
            idx, _, text = nxt
            if not (text == "-" or text.startswith("- ")):
                break
            self._pos = idx + 1
            items.append(self._parse_sequence_item(seq_indent, text))
        return items

    def _parse_sequence_item(self, seq_indent: int, text: str) -> Any:
        after_dash = text[1:]
        if not after_dash.strip():
            return self.parse_block(seq_indent + 1)
        leading = len(after_dash) - len(after_dash.lstrip(" "))
        content = after_dash[leading:]
        if content in BLOCK_SCALAR_HEADERS:
            return self._parse_block_scalar(seq_indent, content)
        item_indent = seq_indent + 1 + leading
        pair = _split_key_value(content)
        if pair is None:
            return _parse_scalar(content)
        first_val = self._parse_mapping_value(item_indent, pair[1])
        return self._parse_mapping(item_indent, initial={pair[0]: first_val})


def parse_yaml_documents(text: str) -> list[Any]:
    """Parse multi-document YAML text into a list of non-empty Python objects."""
    chunks: list[list[str]] = [[]]
    for raw_line in text.splitlines():
        stripped = raw_line.strip()
        if stripped == "---" or stripped.startswith("--- "):
            chunks.append([])
            continue
        if stripped == "...":
            chunks.append([])
            continue
        chunks[-1].append(raw_line)
    docs: list[Any] = []
    for chunk in chunks:
        parser = YamlParser(chunk)
        doc = parser.parse_block(0)
        if doc is not None:
            docs.append(doc)
    return docs


def _is_placeholder(value: str) -> bool:
    lowered = value.strip().lower()
    if not lowered:
        return False
    if lowered.startswith(PLACEHOLDER_PREFIXES):
        return True
    return lowered.startswith("<") and lowered.endswith(">")


def _is_allowed_ip(raw_ip: str) -> bool:
    if raw_ip in ALLOWED_EXACT_IPS:
        return True
    try:
        addr = ipaddress.IPv4Address(raw_ip)
    except ipaddress.AddressValueError:
        return True
    return any(addr in net for net in ALLOWED_NETWORKS)


def _check_text_leaks(rel_path: str, text: str, errors: list[str]) -> None:
    if PRIVATE_KEY_RE.search(text):
        errors.append(f"[SECRET] Private key marker found in {rel_path}")
    if INLINE_REDIS_PASS_RE.search(text):
        errors.append(f"[SECRET] Literal --requirepass value found in {rel_path}")
    for match in IPV4_RE.finditer(text):
        ip = match.group(0)
        if not _is_allowed_ip(ip):
            errors.append(f"[SECRET] Public or disallowed IPv4 {ip} found in {rel_path}")


def _check_secret_doc(rel_path: str, doc: dict[str, Any], errors: list[str]) -> None:
    if not rel_path.endswith(".example.yaml"):
        errors.append(f"[SECRET] Real Secret manifest must not be committed: {rel_path}")
        return
    if doc.get("data"):
        errors.append(f"[SECRET] {rel_path} must use placeholder stringData, not base64 data")
    string_data = doc.get("stringData")
    if not isinstance(string_data, dict) or not string_data:
        errors.append(f"[SECRET] {rel_path} must declare non-empty placeholder stringData")
        return
    for key, val in string_data.items():
        if not isinstance(val, str):
            errors.append(f"[SECRET] {rel_path}: stringData.{key} must be a string placeholder")
            continue
        dsn_match = re.match(r"^postgres(?:ql)?://[^:]+:([^@]+)@", val)
        target = dsn_match.group(1) if dsn_match else val
        if not _is_placeholder(target):
            errors.append(f"[SECRET] {rel_path}: stringData.{key} must be an explicit placeholder")


def _effective_uid(pod_sc: dict[str, Any], ctr_sc: dict[str, Any]) -> Any:
    if "runAsUser" in ctr_sc:
        return ctr_sc["runAsUser"]
    return pod_sc.get("runAsUser")


def _effective_non_root(pod_sc: dict[str, Any], ctr_sc: dict[str, Any]) -> Any:
    if "runAsNonRoot" in ctr_sc:
        return ctr_sc["runAsNonRoot"]
    return pod_sc.get("runAsNonRoot")


def _check_container_security(
    label: str, pod_sc: dict[str, Any], container: dict[str, Any], errors: list[str]
) -> None:
    ctr_sc = container.get("securityContext")
    if not isinstance(ctr_sc, dict):
        errors.append(f"[SECURITY] {label}: missing container securityContext")
        return
    if _effective_non_root(pod_sc, ctr_sc) is not True:
        errors.append(f"[SECURITY] {label}: runAsNonRoot must be true")
    uid = _effective_uid(pod_sc, ctr_sc)
    if not isinstance(uid, int) or isinstance(uid, bool) or uid <= 0:
        errors.append(f"[SECURITY] {label}: runAsUser must be a positive non-zero UID (got {uid!r})")
    if ctr_sc.get("allowPrivilegeEscalation") is not False:
        errors.append(f"[SECURITY] {label}: allowPrivilegeEscalation must be false")
    caps = ctr_sc.get("capabilities")
    drop = caps.get("drop") if isinstance(caps, dict) else None
    if not isinstance(drop, list) or "ALL" not in [str(c).upper() for c in drop]:
        errors.append(f"[SECURITY] {label}: capabilities.drop must include ALL")


def _check_container_probes_and_resources(
    label: str, container: dict[str, Any], errors: list[str]
) -> None:
    for probe in ("livenessProbe", "readinessProbe"):
        if not isinstance(container.get(probe), dict) or not container[probe]:
            errors.append(f"[PROBE] {label}: missing {probe}")
    resources = container.get("resources")
    if not isinstance(resources, dict):
        errors.append(f"[RESOURCES] {label}: missing resources requests/limits")
        return
    for section in ("requests", "limits"):
        block = resources.get(section)
        if not isinstance(block, dict) or not block.get("cpu") or not block.get("memory"):
            errors.append(f"[RESOURCES] {label}: missing resources.{section}.cpu or memory")


def _check_workload(rel_path: str, doc: dict[str, Any], errors: list[str]) -> None:
    kind = str(doc.get("kind", "Workload"))
    name = str((doc.get("metadata") or {}).get("name", "unnamed"))
    spec = doc.get("spec") if isinstance(doc.get("spec"), dict) else {}
    template = spec.get("template") if isinstance(spec.get("template"), dict) else {}
    pod_spec = template.get("spec") if isinstance(template.get("spec"), dict) else {}
    pod_sc = pod_spec.get("securityContext") if isinstance(pod_spec.get("securityContext"), dict) else {}
    if pod_sc.get("runAsNonRoot") is False:
        errors.append(f"[SECURITY] {rel_path} ({kind}/{name}): pod runAsNonRoot must not be false")
    if pod_sc.get("runAsUser") == 0:
        errors.append(f"[SECURITY] {rel_path} ({kind}/{name}): pod runAsUser must not be 0")
    containers = pod_spec.get("containers")
    if not isinstance(containers, list) or not containers:
        errors.append(f"[WORKLOAD] {rel_path} ({kind}/{name}): missing containers list")
        return
    for ctr in containers:
        if not isinstance(ctr, dict):
            continue
        label = f"{rel_path} ({kind}/{name}/{ctr.get('name', '?')})"
        _check_container_security(label, pod_sc, ctr, errors)
        _check_container_probes_and_resources(label, ctr, errors)
    for init_ctr in pod_spec.get("initContainers") or []:
        if isinstance(init_ctr, dict):
            label = f"{rel_path} ({kind}/{name}/init:{init_ctr.get('name', '?')})"
            _check_container_security(label, pod_sc, init_ctr, errors)
    _check_harbor_workload_contracts(rel_path, name, spec, pod_sc, containers, errors)


def _check_harbor_workload_contracts(
    rel_path: str,
    name: str,
    spec: dict[str, Any],
    pod_sc: dict[str, Any],
    containers: list[Any],
    errors: list[str],
) -> None:
    if name == "harbor-api":
        if not isinstance(spec.get("replicas"), int) or spec["replicas"] < 2:
            errors.append(f"[HA] {rel_path}: harbor-api must declare replicas >= 2")
        strategy = spec.get("strategy") if isinstance(spec.get("strategy"), dict) else {}
        rolling = strategy.get("rollingUpdate") if isinstance(strategy.get("rollingUpdate"), dict) else {}
        if strategy.get("type") != "RollingUpdate" or rolling.get("maxUnavailable") != 0:
            errors.append(f"[HA] {rel_path}: harbor-api must use RollingUpdate with maxUnavailable: 0")
        if pod_sc.get("fsGroup") != 101:
            errors.append(f"[SECURITY] {rel_path}: harbor-api pod fsGroup must be 101")
        for ctr in containers:
            if isinstance(ctr, dict):
                ctr_sc = ctr.get("securityContext") or {}
                if _effective_uid(pod_sc, ctr_sc) != 100:
                    errors.append(f"[SECURITY] {rel_path}: harbor-api runAsUser must be 100")
    if name == "harbor-web":
        for ctr in containers:
            if isinstance(ctr, dict):
                ctr_sc = ctr.get("securityContext") or {}
                if _effective_uid(pod_sc, ctr_sc) != 101:
                    errors.append(f"[SECURITY] {rel_path}: harbor-web runAsUser must be 101")


def _check_patch_doc(rel_path: str, doc: dict[str, Any], errors: list[str]) -> None:
    spec = doc.get("spec") if isinstance(doc.get("spec"), dict) else {}
    template = spec.get("template") if isinstance(spec.get("template"), dict) else {}
    pod_spec = template.get("spec") if isinstance(template.get("spec"), dict) else {}
    pod_sc = pod_spec.get("securityContext") if isinstance(pod_spec.get("securityContext"), dict) else {}
    if pod_sc.get("runAsUser") == 0 or pod_sc.get("runAsNonRoot") is False:
        errors.append(f"[SECURITY] {rel_path}: patch must not weaken pod securityContext")
    for ctr in pod_spec.get("containers") or []:
        if not isinstance(ctr, dict):
            continue
        ctr_sc = ctr.get("securityContext") if isinstance(ctr.get("securityContext"), dict) else {}
        if ctr_sc.get("runAsUser") == 0 or ctr_sc.get("runAsNonRoot") is False:
            errors.append(f"[SECURITY] {rel_path}: patch must not run container as root")
        if ctr_sc.get("allowPrivilegeEscalation") is True:
            errors.append(f"[SECURITY] {rel_path}: patch must not allow privilege escalation")


def _check_kustomization(
    k8s_root: Path, kust_path: Path, *, is_base: bool, errors: list[str]
) -> list[Path]:
    rel = kust_path.relative_to(k8s_root).as_posix()
    if not kust_path.is_file():
        errors.append(f"[KUSTOMIZE] Missing {rel}")
        return []
    docs = parse_yaml_documents(kust_path.read_text(encoding="utf-8"))
    if not docs or not isinstance(docs[0], dict):
        errors.append(f"[KUSTOMIZE] Malformed {rel}")
        return []
    doc = docs[0]
    resources = doc.get("resources")
    if not isinstance(resources, list) or not resources:
        errors.append(f"[KUSTOMIZE] {rel} must declare non-empty resources list")
        return []
    referenced: list[Path] = []
    for entry in resources:
        target = (kust_path.parent / str(entry)).resolve()
        if is_base and str(entry).endswith("secret.example.yaml"):
            errors.append(f"[SECRET] {rel} must not include secret.example.yaml in resources")
        if not target.exists():
            errors.append(f"[KUSTOMIZE] {rel} references missing resource: {entry}")
        else:
            referenced.append(target)
    for patch in doc.get("patches") or []:
        patch_path = patch.get("path") if isinstance(patch, dict) else patch
        if patch_path and not (kust_path.parent / str(patch_path)).is_file():
            errors.append(f"[KUSTOMIZE] {rel} references missing patch: {patch_path}")
    return referenced


def _check_cluster_policies(base_docs: list[tuple[str, dict[str, Any]]], errors: list[str]) -> None:
    has_default_deny = False
    allow_netpol_count = 0
    has_valid_hpa = False
    for _, doc in base_docs:
        kind = doc.get("kind")
        spec = doc.get("spec") if isinstance(doc.get("spec"), dict) else {}
        if kind == "NetworkPolicy":
            pod_sel = spec.get("podSelector")
            policy_types = spec.get("policyTypes") or []
            if pod_sel == {} and "Ingress" in policy_types and not spec.get("ingress"):
                has_default_deny = True
            elif spec.get("ingress"):
                allow_netpol_count += 1
        elif kind == "HorizontalPodAutoscaler":
            target = spec.get("scaleTargetRef") if isinstance(spec.get("scaleTargetRef"), dict) else {}
            min_r = spec.get("minReplicas")
            max_r = spec.get("maxReplicas")
            if (
                doc.get("apiVersion") == "autoscaling/v2"
                and target.get("name") == "harbor-api"
                and isinstance(min_r, int) and min_r >= 2
                and isinstance(max_r, int) and max_r >= 4
                and isinstance(spec.get("metrics"), list) and spec["metrics"]
            ):
                has_valid_hpa = True
    if not has_default_deny:
        errors.append("[NETPOL] Missing default-deny Ingress NetworkPolicy (podSelector: {}, policyTypes: [Ingress])")
    if allow_netpol_count < 1:
        errors.append("[NETPOL] Missing explicit least-privilege allow NetworkPolicy rules")
    if not has_valid_hpa:
        errors.append("[HPA] Missing autoscaling/v2 HorizontalPodAutoscaler for harbor-api (min>=2, max>=4)")


def _validate_single_doc(
    rel: str,
    file_name: str,
    doc: Any,
    base_docs: list[tuple[str, dict[str, Any]]],
    errors: list[str],
) -> int:
    if not isinstance(doc, dict):
        return 0
    if rel.startswith("base/"):
        base_docs.append((rel, doc))
    kind = doc.get("kind")
    if kind == "Secret":
        _check_secret_doc(rel, doc, errors)
        return 0
    if rel.startswith("base/") and kind in WORKLOAD_KINDS:
        _check_workload(rel, doc, errors)
        return 1
    if rel.startswith("overlays/") and file_name != "kustomization.yaml":
        _check_patch_doc(rel, doc, errors)
    return 0


def validate_k8s_tree(k8s_root: Path) -> list[str]:
    """Validate a deploy/k8s/ directory tree and return all contract errors."""
    errors: list[str] = []
    if not k8s_root.is_dir():
        return [f"[MISSING] k8s manifest directory not found: {k8s_root}"]

    _check_kustomization(k8s_root, k8s_root / "base" / "kustomization.yaml", is_base=True, errors=errors)
    for overlay in REQUIRED_OVERLAYS:
        overlay_kust = k8s_root / "overlays" / overlay / "kustomization.yaml"
        _check_kustomization(k8s_root, overlay_kust, is_base=False, errors=errors)
    if not (k8s_root / "base" / "secret.example.yaml").is_file():
        errors.append("[MISSING] base/secret.example.yaml is required")

    base_docs: list[tuple[str, dict[str, Any]]] = []
    workload_count = 0
    for yaml_path in sorted(k8s_root.rglob("*.yaml")):
        rel = yaml_path.relative_to(k8s_root).as_posix()
        text = yaml_path.read_text(encoding="utf-8")
        _check_text_leaks(rel, text, errors)
        try:
            docs = parse_yaml_documents(text)
        except ValueError as exc:
            errors.append(f"[YAML] Parse error in {rel}: {exc}")
            continue
        for doc in docs:
            workload_count += _validate_single_doc(rel, yaml_path.name, doc, base_docs, errors)

    if workload_count == 0:
        errors.append("[WORKLOAD] No Deployment or StatefulSet manifests found in base/")
    _check_cluster_policies(base_docs, errors)
    return errors


def _write_synthetic_fixture(root: Path) -> None:
    files = {
        "base/kustomization.yaml": (
            "apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\n"
            "resources:\n  - api.yaml\n  - networkpolicy.yaml\n  - hpa.yaml\n"
        ),
        "base/secret.example.yaml": (
            "apiVersion: v1\nkind: Secret\nmetadata:\n  name: harbor-secrets\n"
            "stringData:\n  HARBOR_REDIS_PASSWORD: change-me-redis-password\n"
        ),
        "base/api.yaml": (
            "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: harbor-api\n"
            "spec:\n  replicas: 2\n  strategy:\n    type: RollingUpdate\n"
            "    rollingUpdate:\n      maxUnavailable: 0\n  template:\n    spec:\n"
            "      securityContext:\n        runAsNonRoot: true\n        runAsUser: 100\n"
            "        runAsGroup: 101\n        fsGroup: 101\n      containers:\n"
            "        - name: harbor-api\n          image: harbor-api:m2\n"
            "          command:\n            - sh\n            - -c\n            - |\n"
            "              exec /usr/local/bin/harbor-api serve\n"
            "          securityContext:\n            allowPrivilegeEscalation: false\n"
            "            capabilities:\n              drop: [ALL]\n"
            "          livenessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n"
            "          readinessProbe:\n            httpGet:\n              path: /readyz\n              port: 8080\n"
            "          resources:\n            requests:\n              cpu: 100m\n              memory: 128Mi\n"
            "            limits:\n              cpu: 500m\n              memory: 512Mi\n"
        ),
        "base/networkpolicy.yaml": (
            "apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: default-deny\n"
            "spec:\n  podSelector: {}\n  policyTypes:\n    - Ingress\n---\n"
            "apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: allow-api\n"
            "spec:\n  podSelector:\n    matchLabels:\n      app: harbor-api\n  policyTypes: [Ingress]\n"
            "  ingress:\n    - from:\n        - podSelector:\n            matchLabels:\n              app: harbor-web\n"
        ),
        "base/hpa.yaml": (
            "apiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\nmetadata:\n  name: harbor-api\n"
            "spec:\n  scaleTargetRef:\n    apiVersion: apps/v1\n    kind: Deployment\n    name: harbor-api\n"
            "  minReplicas: 2\n  maxReplicas: 4\n  metrics:\n    - type: Resource\n"
        ),
        "overlays/kind/kustomization.yaml": (
            "apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\n"
            "resources:\n  - ../../base\npatches:\n  - path: patches.yaml\n"
        ),
        "overlays/kind/patches.yaml": (
            "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: harbor-api\n"
            "spec:\n  replicas: 1\n"
        ),
        "overlays/vps2/kustomization.yaml": (
            "apiVersion: kustomize.config.k8s.io/v1beta1\nkind: Kustomization\n"
            "resources:\n  - ../../base\npatches:\n  - path: patches.yaml\n"
        ),
        "overlays/vps2/patches.yaml": (
            "apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: harbor-api\n"
            "spec:\n  replicas: 2\n"
        ),
    }
    for rel, content in files.items():
        path = root / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8", newline="\n")


def _assert_negative_case(name: str, mutator: Any, expected_token: str) -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _write_synthetic_fixture(root)
        mutator(root)
        errs = validate_k8s_tree(root)
        if not any(expected_token in err for err in errs):
            raise AssertionError(f"Self-test '{name}' did not catch {expected_token!r}; got {errs}")


def run_self_test() -> int:
    """Run positive and negative synthetic fixture checks."""
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        _write_synthetic_fixture(root)
        errs = validate_k8s_tree(root)
        if errs:
            print(f"[FAIL] Self-test positive fixture failed: {errs}", file=sys.stderr)
            return 1

    pem_marker = "-----BEGIN " + "RSA PRIVATE KEY-----"
    cases = [
        ("missing_probe", lambda r: _replace(r / "base/api.yaml", "livenessProbe:", "startupUnused:"), "[PROBE]"),
        ("root_uid", lambda r: _replace(r / "base/api.yaml", "runAsUser: 100", "runAsUser: 0"), "[SECURITY]"),
        ("priv_esc", lambda r: _replace(r / "base/api.yaml", "allowPrivilegeEscalation: false", "allowPrivilegeEscalation: true"), "[SECURITY]"),
        ("caps_drop", lambda r: _replace(r / "base/api.yaml", "drop: [ALL]", "drop: [NET_RAW]"), "[SECURITY]"),
        ("public_ip", lambda r: _append(r / "base/api.yaml", "\n# 93.184.216.34\n"), "[SECRET]"),
        ("private_key", lambda r: _append(r / "base/secret.example.yaml", f"\n# {pem_marker}\n"), "[SECRET]"),
        ("missing_netpol", lambda r: (r / "base/networkpolicy.yaml").write_text("", encoding="utf-8"), "[NETPOL]"),
        ("missing_limits", lambda r: _replace(r / "base/api.yaml", "limits:", "unusedLimits:"), "[RESOURCES]"),
        ("real_secret", lambda r: _replace(r / "base/secret.example.yaml", "change-me-redis-password", "s3cr3tProdPass!"), "[SECRET]"),
        ("missing_hpa", lambda r: _replace(r / "base/hpa.yaml", "minReplicas: 2", "minReplicas: 1"), "[HPA]"),
    ]
    for name, mutator, expected_token in cases:
        _assert_negative_case(name, mutator, expected_token)

    print(f"[PASS] verify_k8s_manifests self-test verified 1 positive + {len(cases)} negative cases.")
    return 0


def _replace(path: Path, old: str, new: str) -> None:
    text = path.read_text(encoding="utf-8")
    assert old in text, f"Fixture token {old!r} not found in {path}"
    path.write_text(text.replace(old, new, 1), encoding="utf-8", newline="\n")


def _append(path: Path, suffix: str) -> None:
    path.write_text(path.read_text(encoding="utf-8") + suffix, encoding="utf-8", newline="\n")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Validate Harbor deploy/k8s manifests.")
    parser.add_argument("--self-test", action="store_true", help="Run built-in positive/negative fixture tests")
    parser.add_argument("--k8s-dir", type=Path, default=ROOT / "deploy" / "k8s", help="Path to deploy/k8s directory")
    args = parser.parse_args(argv)
    if args.self_test:
        return run_self_test()
    errors = validate_k8s_tree(args.k8s_dir)
    if errors:
        print(f"[FAIL] k8s manifest contract check failed ({len(errors)} issue(s)):", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    yaml_count = len(list(args.k8s_dir.rglob("*.yaml")))
    print(f"[PASS] k8s manifest contract verified ({yaml_count} YAML files, zero secrets, security/probes/resources/netpol/HPA OK).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
