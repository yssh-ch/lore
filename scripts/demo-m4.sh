#!/usr/bin/env bash
# M4 demo: two clones working at the same time, through `lore sync` alone.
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

echo "== A workspace for two"
git init --quiet --bare --initial-branch=main "$WORK/remote.git"
git clone --quiet "$WORK/remote.git" "$WORK/user-a" 2> /dev/null
git -C "$WORK/user-a" symbolic-ref HEAD refs/heads/main
as user-a init > /dev/null
sed -i.bak 's/^members:/members:\
  - handle: user-b\
    name: User B/' lore.config.yaml && rm lore.config.yaml.bak
as user-a new "Vector databases" --summary "Which one to use, and when Postgres is enough."
as user-a sync
git clone --quiet "$WORK/remote.git" "$WORK/user-b"
as user-b new "Prompt caching" --summary "What to cache, and how to measure it."
as user-b sync
as user-a sync

echo
echo "== Both work at once: different topics, and questions on the same one"
as user-a finding vector-databases "Six million rows stayed under 80 ms." --confidence high --source https://example.com/load
as user-a ask prompt-caching "Does order matter?"
as user-b finding prompt-caching "Only an identical prefix is reused." --confidence high --source https://example.com/cache
as user-b ask vector-databases "What about deletes?"
as user-b ask prompt-caching "Note to self: measure the hit rate."
as user-a sync
as user-b sync
as user-a sync -m "nothing new, just receiving"
echo
echo "Same commit in both clones:"
git -C "$WORK/user-a" log --oneline -1
git -C "$WORK/user-b" log --oneline -1
as user-a questions

echo
echo "== A secret is stopped before it enters history"
as user-a finding vector-databases "Connect with AKIA""IOSFODNN7EXAMPLE." --confidence low
as user-a sync || echo "(stopped, exit $?)"
sed -i.bak 's/AKIA[A-Z0-9]*/[removed]/' "$WORK/user-a/topics/vector-databases.md" && rm "$WORK/user-a/topics/"*.bak

echo
echo "== Offline: work is kept and sent later"
mv "$WORK/remote.git" "$WORK/away.git"
as user-a sync || echo "(not sent, exit $?)"
mv "$WORK/away.git" "$WORK/remote.git"
as user-a sync

echo
echo "== A real conflict: the same line, changed by both"
sed -i.bak 's/^summary: .*/summary: Changed by user-b./' "$WORK/user-b/topics/vector-databases.md"
sed -i.bak 's/^summary: .*/summary: Changed by user-a./' "$WORK/user-a/topics/vector-databases.md"
rm "$WORK"/*/topics/*.bak
as user-a sync
as user-b sync || echo "(stopped, exit $?)"
echo
echo "user-b's files are as they were:"
grep '^summary' "$WORK/user-b/topics/vector-databases.md"

echo
echo "== Who changed what"
as user-a history vector-databases
