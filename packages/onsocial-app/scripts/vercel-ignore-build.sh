#!/bin/sh
# Vercel ignoreCommand for @onsocial/app.
# Exit 0 skips the build. Exit 1 builds.
# A set VERCEL_ENV other than production skips before any file comparison.
# An unset VERCEL_ENV keeps the production comparison so a missing value
# cannot skip a production build.
# A missing parent commit or a comparison failure builds.
# When .git is absent, compare the Vercel commit through the GitHub API.

if [ -n "${VERCEL_ENV:-}" ] && [ "$VERCEL_ENV" != production ]; then
  exit 0
fi

watched_paths='
packages/onsocial-app
packages/onsocial-rpc
packages/onsocial-sdk
packages/onsocial-text-card
packages/onsocial-ui
pnpm-lock.yaml
pnpm-workspace.yaml
package.json
vercel.json
tsconfig.json
.npmrc
'

find_root() {
  dir=$(pwd)
  while :; do
    if [ -d "$dir/packages/onsocial-app" ]; then
      printf '%s\n' "$dir"
      return 0
    fi
    parent=$(dirname "$dir")
    if [ "$parent" = "$dir" ]; then
      return 1
    fi
    dir=$parent
  done
}

compare_git() {
  git diff --quiet HEAD^ HEAD -- $watched_paths
}

compare_github() {
  sha=${VERCEL_GIT_COMMIT_SHA:-}
  owner=${VERCEL_GIT_REPO_OWNER:-}
  slug=${VERCEL_GIT_REPO_SLUG:-}
  api=${VERCEL_IGNORE_GITHUB_API:-https://api.github.com}

  if [ -z "$sha" ] || [ -z "$owner" ] || [ -z "$slug" ]; then
    return 1
  fi
  if ! command -v curl >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
    return 1
  fi

  payload=$(
    curl -fsS \
      --connect-timeout 5 \
      --max-time 15 \
      -H 'Accept: application/vnd.github+json' \
      -H 'User-Agent: onsocial-app-ignore-build' \
      "$api/repos/$owner/$slug/commits/$sha"
  ) || return 1

  printf '%s' "$payload" | node -e '
const watched = process.argv.slice(1);
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  raw += chunk;
});
process.stdin.on("end", () => {
  let commit;
  try {
    commit = JSON.parse(raw);
  } catch {
    process.exit(1);
  }
  if (!Array.isArray(commit.parents) || commit.parents.length === 0) {
    process.exit(1);
  }
  if (!Array.isArray(commit.files) || commit.files.length >= 300) {
    process.exit(1);
  }
  const touches = (name) =>
    typeof name === "string" &&
    watched.some((path) => name === path || name.startsWith(path + "/"));
  const hit = commit.files.some(
    (file) => touches(file.filename) || touches(file.previous_filename)
  );
  process.exit(hit ? 1 : 0);
});
' $watched_paths
}

if root=$(git rev-parse --show-toplevel 2>/dev/null); then
  cd "$root" || exit 1

  if [ ! -d packages/onsocial-app ]; then
    exit 1
  fi

  if ! git rev-parse --verify --quiet HEAD^ >/dev/null 2>&1; then
    exit 1
  fi

  compare_git
  status=$?
  if [ "$status" -eq 0 ]; then
    exit 0
  fi
  exit 1
fi

root=$(find_root) || exit 1
cd "$root" || exit 1

if [ ! -d packages/onsocial-app ]; then
  exit 1
fi

compare_github
status=$?
if [ "$status" -eq 0 ]; then
  exit 0
fi
exit 1
