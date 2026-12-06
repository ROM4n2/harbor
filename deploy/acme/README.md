# acme.sh DNS-01 hook for Aliyun IDN zones

Why this exists: `dns_ali` (acme.sh built-in) sends `DescribeDomainRecords` with the
**punycode** zone name. When the zone is registered in Aliyun Cloud DNS under its
**Unicode** form (e.g. `my小宇.world`, punycode `xn--my-qc1d4t.world`), the API answers
`InvalidDomainName.Format` and DNS-01 never completes. This hook uses the zone's Unicode
`DomainName` (resolved from `DescribeDomains`, matching `PunyCode`) and manages only the
`_acme-challenge` TXT records.

## Install (VPS, root)

```bash
cd /srv/harbor && git pull --ff-only
install -d -m 700 /root/.acme.sh                           # acme.sh workdir must exist
cp deploy/acme/dns_myali_helper.py /root/.acme.sh/dns_myali_helper.py
cp deploy/acme/dns_myali.sh        /root/.acme.sh/dnsapi/dns_myali.sh
chmod 700 /root/.acme.sh/dns_myali_helper.py /root/.acme.sh/dnsapi/dns_myali.sh
# credentials (root-only, never committed). Replace with the RAM sub-account AK.
umask 077
printf "export Ali_Key='%s'\nexport Ali_Secret='%s'\n" '<ALIYUN_AK_ID>' '<ALIYUN_AK_SECRET>' > /root/.acme.sh/myali.env
chmod 600 /root/.acme.sh/myali.env
python3 /root/.acme.sh/dns_myali_helper.py selftest     # add/describe/delete round-trip
```

## Issue / renew (auto)

```bash
~/.acme.sh/acme.sh --issue --dns dns_myali --keylength ec-256 \
  -d xn--my-qc1d4t.world -d '*.xn--my-qc1d4t.world' --dnssleep 30 --force

~/.acme.sh/acme.sh --install-cert -d xn--my-qc1d4t.world --ecc \
  --key-file       /opt/harbor/certs/privkey.pem \
  --fullchain-file /opt/harbor/certs/fullchain.pem \
  --reloadcmd      'chown root:101 /opt/harbor/certs/privkey.pem /opt/harbor/certs/fullchain.pem && chmod 640 /opt/harbor/certs/privkey.pem && chmod 644 /opt/harbor/certs/fullchain.pem && docker exec harbor-web nginx -s reload'
```

acme.sh records `Le_Webroot=dns_myali` in the domain conf, so the daily cron renews
automatically using this hook. Verify with `acme.sh --list` and `crontab -l | grep acme`.
