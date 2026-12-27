#!/usr/bin/env bash
# One-time provisioning for an existing nginx host with a configured Certbot account.
set -euo pipefail
host=${1:?Supply a dedicated DNS hostname}
[[ $host =~ ^[a-z0-9][a-z0-9.-]+$ ]]
conf=/etc/nginx/sites-available/relay-ndr
link=/etc/nginx/sites-enabled/relay-ndr
test ! -e "$conf" && test ! -e "$link" || { echo 'Relay site already exists'; exit 1; }
template=/opt/relay-ndr/current/deploy/relay-ndr.nginx
test -f "$template"
nginx -t
install -d -m 755 /var/www/relay-ndr-acme
sed -n '/^server {/,/^}/p' "$template" | sed '/^}/q' | sed "s/RELAY_HOST/$host/g" > "$conf"
ln -s "$conf" "$link"
trap 'unlink "$link"; mv "$conf" "$conf.failed-$(date +%s)"; nginx -t && systemctl reload nginx' ERR
nginx -t
systemctl reload nginx
certbot certonly --non-interactive --webroot -w /var/www/relay-ndr-acme --cert-name "$host" -d "$host"
sed "s/RELAY_HOST/$host/g" "$template" > "$conf"
nginx -t
systemctl reload nginx
trap - ERR
