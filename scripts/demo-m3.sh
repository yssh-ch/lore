#!/usr/bin/env bash
# M3 demo: a question travels from user-b's clone to user-a's and the answer comes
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
git clone --quiet "$WORK/remote.git" "$WORK/user-a" 2> /dev/null
cd "$WORK/user-a" && git symbolic-ref HEAD refs/heads/main
as user-a init > /dev/null
cat >> "$WORK/user-a/members.txt" <<'MEMBERS'
members:
  - handle: user-b
    name: User B
MEMBERS
sed -i.bak -e '/^members:/{r members.txt
d
}' lore.config.yaml && rm lore.config.yaml.bak members.txt
as user-a new "Vector databases" --summary "Which one to use, and when Postgres is enough."
git -C "$WORK/user-a" add --all
GIT_AUTHOR_NAME=user-a GIT_AUTHOR_EMAIL=user-a@example.com GIT_COMMITTER_NAME=user-a GIT_COMMITTER_EMAIL=user-a@example.com \
  git -C "$WORK/user-a" commit --quiet -m "set up"
git -C "$WORK/user-a" push --quiet origin main
git clone --quiet "$WORK/remote.git" "$WORK/user-b"

echo
echo "== User B asks. User A's topic is not touched"
as user-b ask vector-databases "Does pgvector hold up beyond two million rows?" \
  --context "We expect five million by spring." --priority high
as user-b attention
share user-b

echo
echo "== User A's next session starts with it"
share user-a
as user-a attention
as user-a ack Q-0001

echo
echo "== User A folds it into the research and points to the answer"
as user-a finding vector-databases "pgvector stayed under 80 ms up to six million rows with an HNSW index." \
  --confidence high --source "Load test — https://example.com/load-test"
as user-a resolve Q-0001 --in "Catalogs" || echo "(refused: the pointer must lead somewhere)"
as user-a resolve Q-0001 --in "Findings"
as user-a attention
share user-a

echo
echo "== User B sees the answer"
share user-b
as user-b questions --topic vector-databases --status answered
as user-b read vector-databases | sed -n '/^## Findings/,/^## Open/p' | sed '$d'
as user-b lint
