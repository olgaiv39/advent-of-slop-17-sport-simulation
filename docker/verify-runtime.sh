#!/usr/bin/env bash
set -euo pipefail

base="http://127.0.0.1:${PORT:-8117}"
metrics=qa-output/docker-metrics.txt
started=$(date +%s%3N)
docker compose up --detach --no-build --wait --wait-timeout 35 web
echo "startup_to_healthy_ms=$(($(date +%s%3N)-started))" | tee -a "$metrics"
id=$(docker compose ps -q web)
test "$(docker inspect --format '{{.State.Health.Status}}' "$id")" = healthy
test "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$id")" = true
test "$(docker inspect --format '{{.HostConfig.Privileged}}' "$id")" = false
test "$(docker inspect --format '{{json .HostConfig.CapDrop}}' "$id")" = '["ALL"]'
docker inspect --format '{{json .HostConfig.SecurityOpt}}' "$id" | grep -q 'no-new-privileges'
docker compose exec -T web sh -ec '
    test "$(id -u)" -ne 0
    test "$(awk "/^Uid:/{print \$2}" /proc/1/status)" -ne 0
    ! command -v node
    ! command -v python
    ! command -v pnpm
    touch /tmp/health-probe && rm /tmp/health-probe
    if touch /srv/site/should-not-be-writable 2>/dev/null; then exit 1; fi
'
test "$(curl -fsS "$base/healthz")" = ok
echo 'health_response=ok' | tee -a "$metrics"
for file in missing-test.js missing-test.webp missing-test.json missing-test.bin; do
    test "$(curl -sS -o /dev/null -w '%{http_code}' "$base/$file")" = 404
done
node scripts/verify-site.mjs served "$base/" "$BUILD_REVISION"
module=$(curl -fsS "$base/ci-release.json" | jq -r '.assets | keys[] | select(test("\\.(m?js)$"))' | head -n 1)
test -n "$module"
curl -fsSI "$base/$module" | grep -Eiq '^Content-Type: (application|text)/javascript'
curl -fsSI "$base/$module" | grep -Eiq '^Cache-Control: .*immutable'
curl -fsSI -H 'Accept-Encoding: gzip' "$base/$module" | grep -Eiq '^Content-Encoding: gzip'
curl -fsSI "$base/preview.png" | grep -Eiq '^Content-Type: image/png'
curl -fsSI "$base/ci-release.json" | grep -Eiq '^Content-Type: application/json'
docker image inspect "$(docker inspect --format '{{.Image}}' "$id")" \
    --format 'image_bytes={{.Size}}{{println}}image_arch={{.Architecture}}' | tee -a "$metrics"
docker compose exec -T web du -sk /srv/site | awk '{print "asset_kib=" $1}' | tee -a "$metrics"
docker stats --no-stream --format 'memory_usage={{.MemUsage}}' "$id" | tee -a "$metrics"
