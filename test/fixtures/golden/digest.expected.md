# Lore digest, 2026-W48

acme-research, 2026-11-01 to 2026-11-25

## New topics

- [dbt semantic layer](../topics/dbt-semantic-layer.md) by @priya: Early notes on defining metrics once in dbt and serving them to BI tools, compared with metrics defined inside each dashboard.
- [SOC 2 evidence collection](../topics/soc2-evidence-collection.md) by @sofia: First notes on collecting SOC 2 evidence continuously instead of in a yearly scramble, and which controls can be automated.

## Updated topics

- [AI coding assistant rollout](../topics/ai-coding-assistant-rollout.md) by @maya
  - 2026-11-23 — @maya added a finding (low): Self-reported time saved was about double
- [BigQuery cost optimization](../topics/bigquery-cost-optimization.md) by @maya
  - 2026-11-18 — @maya added a finding (low): BI Engine looked promising for dashboards
- [BigQuery materialized views](../topics/bigquery-materialized-views.md) by @priya
  - 2026-11-02 — @priya added a finding (high): Views fall back to the base table
- [Change data capture options](../topics/change-data-capture-options.md) by @omar
  - 2026-11-15 — @omar added a finding (high): An abandoned replication slot
- [Customer churn drivers](../topics/customer-churn-drivers.md) by @sofia
  - 2026-11-14 — @sofia added a finding (medium): Ticket count mattered only when combined
- [dbt incremental models](../topics/dbt-incremental-models.md) by @priya
  - 2026-11-12 — @lin added a finding (medium): Microbatch makes backfills restartable
- [Feature flag platforms](../topics/feature-flag-platforms.md) by @maya
  - 2026-11-05 — @maya re-verified
- [Iceberg table format](../topics/iceberg-table-format.md) by @lin
  - 2026-11-08 — @lin added a finding (medium): Every engine we use can read it
- [Kafka consumer lag](../topics/kafka-consumer-lag.md) by @omar
  - 2026-11-20 — @omar added a finding (medium): Two partitions carried 60% of traffic
- [Kubernetes cost visibility](../topics/kubernetes-cost-visibility.md) by @tomas
  - 2026-11-19 — @tomas added a finding (medium): Network egress cannot be attributed
- [LLM evaluation methods](../topics/llm-evaluation-methods.md) by @priya
  - 2026-11-17 — @maya added a finding (medium): A 50-example set runs in 90 seconds
- [LLM prompt caching](../topics/llm-prompt-caching.md) by @priya
  - 2026-11-22 — @priya added a finding (medium): Tool definitions count toward the prefix
- [Passkey authentication](../topics/passkey-authentication.md) by @omar
  - 2026-11-21 — @omar added a finding (low): Cross-device sign-in confused two of five
- [Postgres index tuning](../topics/postgres-index-tuning.md) by @omar
  - 2026-11-01 — @omar re-verified
- [Postgres logical replication](../topics/postgres-logical-replication.md) by @omar
  - 2026-11-16 — @omar added a finding (medium): The 1.2 TB rehearsal
- [RAG chunking strategies](../topics/rag-chunking-strategies.md) by @priya
  - 2026-11-11 — @priya added a finding (low): Overlap above 10% changed nothing
- [Usage-based billing models](../topics/usage-based-billing-models.md) by @sofia
  - 2026-11-13 — @sofia added a finding (medium): Usage alerts cut billing disputes by half

## Unanswered questions

- Q-0002 on [BigQuery cost optimization](../topics/bigquery-cost-optimization.md) (@maya) from @sofia, waiting 5 days, high priority: Which five tables did you apply the partition filter to? Finance wants to repeat this.
- Q-0006 on [Kafka consumer lag](../topics/kafka-consumer-lag.md) (@omar) from @tomas, waiting 4 days, high priority: Should we re-key the orders topic, or add partitions first?
- Q-0011 on [Passkey authentication](../topics/passkey-authentication.md) (@omar) from @sofia, waiting 2 days, high priority: What does support do when someone loses every device?
- Q-0009 on [Snowflake warehouse sizing](../topics/snowflake-warehouse-sizing.md) (@tomas) from @maya, waiting 48 days, past the 7-day target: Have warehouse prices or sizes changed since June?
- Q-0004 on [dbt incremental models](../topics/dbt-incremental-models.md) (@priya) from @lin, waiting 19 days, past the 7-day target: How do we test incremental logic without a full copy of production?
- Q-0013 on [RAG chunking strategies](../topics/rag-chunking-strategies.md) (@priya) from @sofia, waiting 12 days, past the 7-day target: Do tables need their own strategy? Our price lists are mostly tables.
- Q-0008 on [Postgres logical replication](../topics/postgres-logical-replication.md) (@omar) from @lin, waiting 7 days: Can we replicate only a subset of columns to the reporting database?
- Q-0001 on [BigQuery cost optimization](../topics/bigquery-cost-optimization.md) (@maya) from @priya, waiting 6 days: Does this still hold if we move to editions pricing instead of on-demand?
- Q-0012 on [Passkey authentication](../topics/passkey-authentication.md) (@omar) from @maya, waiting 2 days: Do passkeys work in our desktop app's embedded browser?
- Q-0014 on [AI coding assistant rollout](../topics/ai-coding-assistant-rollout.md) (@maya) from @tomas, waiting 1 day: How are other companies handling licence questions?
- Q-0016 on [Usage-based billing models](../topics/usage-based-billing-models.md) (@sofia) from @maya, waiting 10 days, past the 7-day target: How do we show usage to resellers?
