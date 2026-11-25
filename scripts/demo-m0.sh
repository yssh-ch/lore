#!/usr/bin/env bash
# M0 demo: the package builds and the CLI starts.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run --silent build
echo '$ lore --help'
node dist/cli/main.js --help
