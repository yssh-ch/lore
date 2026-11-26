#!/usr/bin/env bash
# M6 demo: the README, followed step by step and timed. Installs Lore from a copy
# of this repository into a throwaway folder, sets up a workspace as user-a, and
# joins it as user-b, down to her assistant's first call through .mcp.json.
set -euo pipefail
cd "$(dirname "$0")/.."

SOURCE="$PWD"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export GIT_CONFIG_SYSTEM=/dev/null npm_config_fund=false npm_config_audit=false npm_config_update_notifier=false
unset LORE_USER LORE_WORKSPACE

person() { # each person has a git identity of their own, and nothing else
  export GIT_CONFIG_GLOBAL="$WORK/$1.gitconfig"
  git config --global user.name "$2"
  git config --global user.email "$1@example.com"
}
run() {
  echo
  echo "\$ $*"
  "$@"
}

echo "== Install"
START=$SECONDS
mkdir "$WORK/lore"
tar -C "$SOURCE" --exclude=node_modules --exclude=dist --exclude=.git -cf - . | tar -C "$WORK/lore" -xf -
cd "$WORK/lore"
npm install --silent 2> /dev/null
npm install --silent --global --prefix "$WORK/global" . 2> /dev/null
export PATH="$WORK/global/bin:$PATH"
run lore --version
command -v lore-mcp > /dev/null
echo "(installed in $((SECONDS - START)) s)"

echo
echo "== Set up a workspace, once per team (user-a)"
person user-a "User A"
mkdir "$WORK/user-a" && cd "$WORK/user-a"
run lore init --handle user-a
run lore install-agent-instructions
git init --quiet --bare --initial-branch=main "$WORK/remote.git"
git remote add origin "$WORK/remote.git"
lore new "Vector databases" --summary "Which one to use, and when Postgres is enough." > /dev/null
run lore sync

echo
echo "== Join it (user-b)"
START=$SECONDS
person user-b "User B"
cd "$WORK"
run git clone --quiet "$WORK/remote.git" user-b
cd user-b
run lore whoami || echo "(not a member yet)"
sed -i.bak 's/^members:/members:\
  - handle: user-b\
    name: User B\
    email: user-b@example.com/' lore.config.yaml && rm lore.config.yaml.bak
run lore whoami
run lore sync

echo
echo "== Her assistant starts the server from .mcp.json"
cat > "$WORK/assistant.mjs" <<'ASSISTANT'
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
const { command, args = [], env } = JSON.parse(readFileSync('.mcp.json', 'utf8')).mcpServers.lore;
const expand = (text) => text.replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (_, name, other) => process.env[name] ?? other ?? '');
const expanded = Object.fromEntries(Object.entries(env).map(([key, value]) => [key, expand(value)]));
const { PATH, HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM } = process.env;
const client = new Client({ name: 'assistant', version: '1' });
await client.connect(new StdioClientTransport({ command, args, env: { PATH, HOME, GIT_CONFIG_GLOBAL, GIT_CONFIG_SYSTEM, ...expanded } }));
for (const [name, input] of [
  ['commit_and_sync', {}],
  ['get_my_attention', {}],
  ['check_before_research', { query: 'which vector database' }],
  ['ask_question', { slug: 'vector-databases', text: 'Does it hold up at five million rows?' }],
  ['commit_and_sync', {}],
]) {
  const result = await client.callTool({ name, arguments: input });
  const data = JSON.parse(result.content[0].text);
  console.log(`${name}: ${data.message ?? `${data.error.code} ${data.error.message}`}`);
  if (result.isError) process.exitCode = 1;
}
await client.close();
ASSISTANT
cp "$WORK/assistant.mjs" "$WORK/lore/assistant.mjs"
node "$WORK/lore/assistant.mjs"
echo
echo "(from git clone to a working assistant in $((SECONDS - START)) s, plus reading and typing)"

echo
echo "== The team at a glance"
cd "$WORK/user-a"
export GIT_CONFIG_GLOBAL="$WORK/user-a.gitconfig"
lore sync > /dev/null
run lore attention
run lore status
run lore digest
