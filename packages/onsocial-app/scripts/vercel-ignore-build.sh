#!/bin/sh
# Vercel ignoreCommand for @onsocial/app.
# Exit 0 skips the build. Exit 1 builds.
# A missing parent commit or a git failure builds.

root=$(git rev-parse --show-toplevel) || exit 1
cd "$root" || exit 1

if [ ! -d packages/onsocial-app ]; then
  exit 1
fi

if ! git rev-parse --verify --quiet HEAD^ >/dev/null 2>&1; then
  exit 1
fi

git diff --quiet HEAD^ HEAD -- \
  packages/onsocial-app \
  packages/onsocial-rpc \
  packages/onsocial-sdk \
  packages/onsocial-text-card \
  packages/onsocial-ui \
  pnpm-lock.yaml \
  pnpm-workspace.yaml \
  package.json \
  vercel.json \
  tsconfig.json \
  .npmrc
status=$?
if [ "$status" -eq 0 ]; then
  exit 0
fi
exit 1
