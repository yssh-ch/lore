#!/usr/bin/env bash
# M2 demo: search and check on a throwaway copy of the 34-topic fixture workspace.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run --silent build
LORE="$PWD/dist/cli/main.js"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cp -R test/fixtures/workspace "$WORK/acme-research"
cd "$WORK/acme-research"
export LORE_USER=user-a

# The fixture is written for 2026-11-25. Topics that are fresh on that day are
# dated today, so the demo looks the same whenever it runs.
sed -i.bak -E "s/^reviewed: 2026-(09-2[6-9]|09-30|1[0-2]-[0-9]{2})$/reviewed: $(date +%F)/" topics/*.md
rm topics/*.bak

lore() {
  echo
  echo "\$ lore $*"
  node "$LORE" "$@"
}

echo "== Has anyone researched this? Yes: read it"
lore check "reduce BigQuery spend"
echo
echo "== Yes, but it needs its owner: stale, draft, archived"
lore check "redis cache stampede"
lore check "dbt semantic layer"
lore check "onboarding email tests"
echo
echo "== No: create it"
lore check "Postgres vacuum tuning"
lore check "GraphQL federation"
lore new "GraphQL federation" --summary "How to split a graph between teams."
lore check "GraphQL federation"

echo
echo "== Full-text search"
lore search "kafka lag"
lore search cost --owner user-f --limit 2

echo
echo "== Files are the truth: a hand edit is found without reindexing"
echo "A zebra was here." >> topics/iceberg-table-format.md
lore search zebra

echo
echo "== Ten scripted queries"
while IFS='|' read -r query expected; do
  found="$(node "$LORE" search "$query" --limit 1 --json | node -e 'process.stdin.on("data", (d) => console.log(JSON.parse(d).results[0]?.slug ?? "nothing"))')"
  if [ "$found" = "$expected" ]; then mark=ok; else mark="expected $expected"; failed=1; fi
  printf '%-45s %-28s %s\n' "$query" "$found" "$mark"
done <<'QUERIES'
reduce BigQuery spend|bigquery-cost-optimization
should we buy BigQuery reserved slots|bigquery-slot-reservations
kafka consumers falling behind|kafka-consumer-lag
Dagster or Airflow for pipelines|airflow-vs-dagster
how to split documents into chunks for RAG|rag-chunking-strategies
passkeys account recovery|passkey-authentication
why do customers churn|customer-churn-drivers
GDPR retention of personal data|gdpr-data-retention
kubernetes horizontal pod autoscaling|kubernetes-autoscaling
Iceberg compaction and catalogs|iceberg-table-format
QUERIES
exit "${failed:-0}"
