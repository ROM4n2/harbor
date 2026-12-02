#!/usr/bin/env bash
# acme.sh DNS-01 hook for Aliyun DNS when the zone is an IDN (Unicode) name.
# Install: cp to /root/.acme.sh/dnsapi/dns_myali.sh; helper to /root/.acme.sh/.
# Use:     acme.sh --issue --dns dns_myali -d <punycode> -d '*.<punycode>'
dns_myali_info='Aliyun DNS (IDN Unicode zone) via alidns RPC'

dns_myali_add() {
  python3 /root/.acme.sh/dns_myali_helper.py add "$1" "$2"
}

dns_myali_rm() {
  python3 /root/.acme.sh/dns_myali_helper.py rm "$1" "$2"
}
