#!/usr/bin/env bash
# Stream a prebuilt, reviewed release archive on stdin. Run as root on the target host.
set -euo pipefail
base=/opt/relay-ndr
service=relay-ndr
export PATH=/opt/node/bin:$PATH
test -x /opt/node/bin/node
if ! systemctl is-active --quiet relay-ndr && ss -lntH 'sport = :3187' | grep -q .; then
  echo 'Port 3187 is in use' >&2
  exit 1
fi
if ! id "$service" >/dev/null 2>&1; then
  useradd --system --home-dir /var/lib/relay-ndr --shell /usr/sbin/nologin --user-group "$service"
fi
install -d -m 755 "$base" "$base/releases"
release=$(mktemp -d "$base/releases/release-XXXXXXXX")
chmod 755 "$release"
tar --no-same-owner -xzf - -C "$release"
cd "$release"
test -f dist/index.html
test -f server/main.js
# Only Express and its JS dependencies are needed on the VM.
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
previous=$(readlink -f "$base/current" || true)
install -m 644 deploy/relay-ndr.service /etc/systemd/system/relay-ndr.service
ln -sfn "$release" "$base/current"
systemctl daemon-reload
systemctl enable relay-ndr
systemctl restart relay-ndr
if ! curl -fsS --retry 5 --retry-delay 1 --retry-connrefused http://127.0.0.1:3187/health; then
  if test -d "$previous" && test "$previous" != "$base/current"; then
    ln -sfn "$previous" "$base/current"
    systemctl restart relay-ndr
  fi
  exit 1
fi
echo " Active release $release"
