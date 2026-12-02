#!/usr/bin/env python3
"""Aliyun DNS-01 hook helper for acme.sh on an IDN (Unicode) zone.

acme.sh's built-in dns_ali queries DescribeDomainRecords with the punycode
name and fails with InvalidDomainName.Format when the zone is registered in
Aliyun DNS under its Unicode form. This helper talks to the alidns RPC API
using the zone's Unicode DomainName instead, so DNS-01 works for such zones.

Usage: dns_myali_helper.py {add|rm|selftest} <fulldomain> [<txtvalue>]
Secrets: env Ali_Key / Ali_Secret, else /root/.acme.sh/myali.env.
"""
import base64
import datetime
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

ENV_FILE = "/root/.acme.sh/myali.env"
TTL = "600"


def _read_env_pairs(path):
    pairs = {}
    if not os.path.exists(path):
        return pairs
    with open(path, encoding="utf-8") as fh:
        for raw in fh:
            line = raw.strip()
            if line.startswith("export "):
                line = line[7:]
            if "=" not in line:
                continue
            key, val = line.split("=", 1)
            pairs[key.strip()] = val.strip().strip("'\"")
    return pairs


def load_secret():
    ak = os.environ.get("Ali_Key")
    sk = os.environ.get("Ali_Secret")
    if ak and sk:
        return ak, sk
    pairs = _read_env_pairs(ENV_FILE)
    return pairs.get("Ali_Key"), pairs.get("Ali_Secret")


def enc(text):
    return urllib.parse.quote(str(text), safe="~")


def call(action, **params):
    ak, sk = load_secret()
    if not ak or not sk:
        sys.exit("Ali_Key/Ali_Secret not set")
    query = {
        "AccessKeyId": ak,
        "Action": action,
        "Format": "JSON",
        "SignatureMethod": "HMAC-SHA1",
        "SignatureNonce": uuid.uuid4().hex,
        "SignatureVersion": "1.0",
        "Timestamp": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
        "Version": "2015-01-09",
    }
    query.update({k: v for k, v in params.items() if v is not None})
    canon = "&".join("%s=%s" % (enc(k), enc(query[k])) for k in sorted(query))
    to_sign = "GET&%2F&" + enc(canon)
    digest = hmac.new((sk + "&").encode(), to_sign.encode(), hashlib.sha1).digest()
    url = "https://alidns.aliyuncs.com/?%s&Signature=%s" % (canon, enc(base64.b64encode(digest).decode()))
    try:
        with urllib.request.urlopen(url, timeout=20) as resp:
            return json.loads(resp.read().decode())
    except urllib.error.HTTPError as err:
        body = err.read().decode()
        try:
            data = json.loads(body)
        except ValueError:
            data = {"raw": body}
        data["_http"] = err.code
        return data


def zones():
    data = call("DescribeDomains")
    if "Domains" not in data:
        sys.exit("DescribeDomains failed: %s" % json.dumps(data, ensure_ascii=False))
    return data["Domains"].get("Domain", [])


def resolve(fulldomain):
    labels = fulldomain.split(".")
    for i in range(1, len(labels)):
        suffix = ".".join(labels[i:])
        for zone in zones():
            if suffix in (zone.get("DomainName"), zone.get("PunyCode")):
                return zone["DomainName"], ".".join(labels[:i])
    sys.exit("no zone matches %s" % fulldomain)


def cmd_add(fulldomain, value):
    zone, rr = resolve(fulldomain)
    data = call("AddDomainRecord", DomainName=zone, RR=rr, Type="TXT", Value=value, TTL=TTL)
    if "RecordId" not in data:
        sys.exit("AddDomainRecord failed: %s" % json.dumps(data, ensure_ascii=False))
    print("added %s %s -> %s" % (zone, rr, data["RecordId"]))


def cmd_rm(fulldomain, value):
    zone, rr = resolve(fulldomain)
    data = call("DescribeDomainRecords", DomainName=zone, RRKeyWord=rr, Type="TXT")
    for rec in data.get("DomainRecords", {}).get("Record", []):
        if rec.get("RR") == rr and rec.get("Value") == value:
            call("DeleteDomainRecord", RecordId=rec["RecordId"])
            print("deleted %s" % rec["RecordId"])
            return
    print("no matching TXT to delete")


def cmd_selftest():
    domain = "_acme-selftest.xn--my-qc1d4t.world"
    token = "selftest-" + uuid.uuid4().hex
    zone, rr = resolve(domain)
    print("zone=%s rr=%s" % (zone, rr))
    cmd_add(domain, token)
    data = call("DescribeDomainRecords", DomainName=zone, RRKeyWord=rr, Type="TXT")
    seen = [r.get("Value") for r in data.get("DomainRecords", {}).get("Record", [])]
    if token not in seen:
        sys.exit("selftest FAILED: token not visible after add")
    cmd_rm(domain, token)
    print("selftest OK")


def main(argv):
    if len(argv) < 2:
        sys.exit("usage: dns_myali_helper.py {add|rm|selftest} <fulldomain> [value]")
    action = argv[1]
    if action == "selftest":
        cmd_selftest()
    elif action in ("add", "rm") and len(argv) >= 4:
        (cmd_add if action == "add" else cmd_rm)(argv[2], argv[3])
    else:
        sys.exit("bad args; usage: {add|rm|selftest} <fulldomain> [value]")


if __name__ == "__main__":
    main(sys.argv)
