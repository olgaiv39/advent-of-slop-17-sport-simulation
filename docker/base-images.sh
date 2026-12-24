#!/usr/bin/env bash
set -euo pipefail

while read -r image; do
    echo "BASE_IMAGE $image"
    manifest=$(docker buildx imagetools inspect "$image")
    printf '%s\n' "$manifest"
    grep -Eq 'Platform:[[:space:]]+linux/amd64' <<< "$manifest"
    grep -Eq 'Platform:[[:space:]]+linux/arm64' <<< "$manifest"
done < <(awk '$1 == "FROM" && $2 ~ /[:@]/ { print $2 }' Dockerfile)
