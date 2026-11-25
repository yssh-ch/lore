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
git clone --quiet "$WORK/remote.git" "$WORK/maya" 2> /dev/null
git -C "$WORK/maya" symbolic-ref HEAD refs/heads/main
as maya init > /dev/null
sed -i.bak 's/^members:/members:\
  - handle: priya\
    name: Priya/' lore.config.yaml && rm lore.config.yaml.bak
as maya new "Vector databases" --summary "Which one to use, and when Postgres is enough."
as maya sync
git clone --quiet "$WORK/remote.git" "$WORK/priya"
as priya new "Prompt caching" --summary "What to cache, and how to measure it."
as priya sync
as maya sync

echo
echo "== Both work at once: different topics, and questions on the same one"
as maya finding vector-databases "Six million rows stayed under 80 ms." --confidence high --source https://example.com/load
as maya ask prompt-caching "Does order matter?"
as priya finding prompt-caching "Only an identical prefix is reused." --confidence high --source https://example.com/cache
as priya ask vector-databases "What about deletes?"
as priya ask prompt-caching "Note to self: measure the hit rate."
as maya sync
as priya sync
as maya sync -m "nothing new, just receiving"
echo
echo "Same commit in both clones:"
git -C "$WORK/maya" log --oneline -1
git -C "$WORK/priya" log --oneline -1
as maya questions

echo
echo "== A secret is stopped before it enters history"
as maya finding vector-databases "Connect with AKIA""IOSFODNN7EXAMPLE." --confidence low
as maya sync || echo "(stopped, exit $?)"
sed -i.bak 's/AKIA[A-Z0-9]*/[removed]/' "$WORK/maya/topics/vector-databases.md" && rm "$WORK/maya/topics/"*.bak

echo
echo "== Offline: work is kept and sent later"
mv "$WORK/remote.git" "$WORK/away.git"
as maya sync || echo "(not sent, exit $?)"
mv "$WORK/away.git" "$WORK/remote.git"
as maya sync

echo
echo "== A real conflict: the same line, changed by both"
sed -i.bak 's/^summary: .*/summary: Changed by priya./' "$WORK/priya/topics/vector-databases.md"
sed -i.bak 's/^summary: .*/summary: Changed by maya./' "$WORK/maya/topics/vector-databases.md"
rm "$WORK"/*/topics/*.bak
as maya sync
as priya sync || echo "(stopped, exit $?)"
echo
echo "priya's files are as they were:"
grep '^summary' "$WORK/priya/topics/vector-databases.md"

echo
echo "== Who changed what"
as maya history vector-databases
