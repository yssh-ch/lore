#!/usr/bin/env bash
# M1 demo: init, new, finding, read, list, lint and reindex in a throwaway workspace.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run --silent build
LORE="$PWD/dist/cli/main.js"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir "$WORK/acme-research"
cd "$WORK/acme-research"
export LORE_USER=user-a

lore() {
  echo
  echo "\$ lore $*"
  node "$LORE" "$@"
}

echo "== Initialize a workspace"
lore init
lore lint

echo
echo "== Create a topic and add findings"
lore new "Vector databases" --summary "Which vector database to use, and when Postgres is enough." --tags ai,search
lore finding vector-databases "Postgres with pgvector was fast enough up to two million rows." \
  --confidence high --source "Load test — https://example.com/load-test"
lore finding vector-databases "Managed services cost about three times as much at our size." \
  --confidence medium --source https://example.com/quotes --source https://example.com/load-test
lore list
lore read vector-databases
lore lint

echo
echo "== Only the owner may edit"
echo "user-b is added as a member, then tries to edit user-a's topic."
sed -i.bak 's/^members:/members:\
  - handle: user-b\
    name: User B/' lore.config.yaml && rm lore.config.yaml.bak
(export LORE_USER=user-b; lore finding vector-databases "Not mine." --confidence low) || echo "(refused, exit $?)"

echo
echo "== The index is disposable"
lore reindex
rm -rf .lore
lore list
lore reindex

echo
echo "== Lint catches a bad file"
cat > topics/bad-topic.md <<'TOPIC'
---
title: Bad topic
slug: something-else
owner: nobody
status: active
related: [missing-topic]
---

## Findings

- A claim with no source and no confidence.
- **2026-11-25** (high) Cites a source that is not listed. [^s4]
TOPIC
if lore lint; then
  echo "lint should have failed" >&2
  exit 1
else
  echo "(lint failed as it should, exit 1)"
fi
