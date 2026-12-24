#!/usr/bin/env bash
set -euo pipefail

probe=src/docker-watch-probe.txt
test ! -e "$probe"
docker compose --profile dev watch --no-up dev > qa-output/docker-watch.log 2>&1 &
watch_pid=$!
trap 'kill "$watch_pid" 2>/dev/null || true; rm -f "$probe"' EXIT
for attempt in {1..10}; do
    if grep -q 'Watch enabled' qa-output/docker-watch.log; then break; fi
    sleep 1
done
expected=container-source-sync
printf '%s' "$expected" > "$probe"
for attempt in {1..12}; do
    actual=$(curl -fsS --max-time 2 "http://127.0.0.1:5173/$probe" 2>/dev/null || true)
    if [ "$actual" = "$expected" ]; then
        echo 'Compose Watch delivered a source change to Vite.'
        exit 0
    fi
    sleep 1
done
cat qa-output/docker-watch.log
exit 1
