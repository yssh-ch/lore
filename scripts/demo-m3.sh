#!/usr/bin/env bash
# M3 demo: a question travels from priya's clone to maya's and the answer comes
# back. Two real clones of one bare repository, in a throwaway directory. Plain
# git moves the files here; demo-m4.sh does it with `lore sync`.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run --silent build
LORE="$PWD/dist/cli/main.js"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null

as() {
  user="$1"
  shift
  cd "$WORK/$user"
  echo
  echo "$user\$ lore $*"
  LORE_USER="$user" node "$LORE" "$@"
}

share() {
  cd "$WORK/$1"
  export GIT_AUTHOR_NAME="$1" GIT_AUTHOR_EMAIL="$1@example.com"
  export GIT_COMMITTER_NAME="$1" GIT_COMMITTER_EMAIL="$1@example.com"
  git add --all
  git diff --cached --quiet || git commit --quiet -m "work by $1"
  git pull --quiet --rebase origin main
  git push --quiet origin HEAD:main
  echo
  echo "($1 shares and receives work: no conflict)"
}

echo "== Two people, one shared workspace"
git init --quiet --bare --initial-branch=main "$WORK/remote.git"
git clone --quiet "$WORK/remote.git" "$WORK/maya" 2> /dev/null
cd "$WORK/maya" && git symbolic-ref HEAD refs/heads/main
as maya init > /dev/null
cat >> "$WORK/maya/members.txt" <<'MEMBERS'
members:
  - handle: priya
    name: Priya
MEMBERS
sed -i.bak -e '/^members:/{r members.txt
d
}' lore.config.yaml && rm lore.config.yaml.bak members.txt
as maya new "Vector databases" --summary "Which one to use, and when Postgres is enough."
git -C "$WORK/maya" add --all
GIT_AUTHOR_NAME=maya GIT_AUTHOR_EMAIL=maya@example.com GIT_COMMITTER_NAME=maya GIT_COMMITTER_EMAIL=maya@example.com \
  git -C "$WORK/maya" commit --quiet -m "set up"
git -C "$WORK/maya" push --quiet origin main
git clone --quiet "$WORK/remote.git" "$WORK/priya"

echo
echo "== Priya asks. Maya's topic is not touched"
as priya ask vector-databases "Does pgvector hold up beyond two million rows?" \
  --context "We expect five million by spring." --priority high
as priya attention
share priya

echo
echo "== Maya's next session starts with it"
share maya
as maya attention
as maya ack Q-0001

echo
echo "== Maya folds it into the research and points to the answer"
as maya finding vector-databases "pgvector stayed under 80 ms up to six million rows with an HNSW index." \
  --confidence high --source "Load test — https://example.com/load-test"
as maya resolve Q-0001 --in "Catalogs" || echo "(refused: the pointer must lead somewhere)"
as maya resolve Q-0001 --in "Findings"
as maya attention
share maya

echo
echo "== Priya sees the answer"
share priya
as priya questions --topic vector-databases --status answered
as priya read vector-databases | sed -n '/^## Findings/,/^## Open/p' | sed '$d'
as priya lint
