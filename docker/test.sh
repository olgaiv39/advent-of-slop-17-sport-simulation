#!/bin/sh
set -eu

node scripts/verify-site.mjs build "$VITE_SITE_URL" "$BUILD_REVISION"
pnpm run test
