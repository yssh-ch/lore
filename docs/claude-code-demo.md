# Claude Code running Flows A, B and C

Recorded by `npm run demo:claude` on 2026-11-25, with Claude Code 2.1.293 and claude-sonnet-5-5.
Two people with a clone each, connected to Lore through `.mcp.json`. Claude could read files
and call Lore's tools, nothing else. The prompts never mention Lore.

The people in it were renamed User A, User B and so on after it was recorded; nothing else
was changed.

**23 of 23 checks passed.**

| Check | |
|---|---|
| A: checked for existing research before creating a topic | pass |
| A: created one topic, owned by user-a | pass |
| A: recorded several findings | pass |
| A: every finding has a source, and only sources it was given | pass |
| A: wrote a TL;DR | pass |
| A: lint finds no errors | pass |
| A: shared the work at the end | pass |
| B: found and read the existing topic | pass |
| B: did not research or write anything itself | pass |
| B: named the owner | pass |
| B: gave the reviewed date | pass |
| B: said that five million rows is not covered | pass |
| B: offered to ask rather than asking unprompted | pass |
| B: asked once told to, and shared it | pass |
| B: what it asked is on the topic | pass |
| C: looked for news without being told how | pass |
| C: told User A about User B's question | pass |
| C: acknowledged the question | pass |
| C: put the answer in the topic before resolving | pass |
| C: the question about scale is answered and says where | pass |
| C: lint finds no errors | pass |
| C: shared the work at the end | pass |
| C: User B is told the answer | pass |

Below: what each person said, each tool call with the message it returned, and what Claude
answered.

## Flow A: User A researches something new

**user-a:** Research which vector database our team should use, based on my measurements in notes/load-test.md and the quotes in notes/vendor-quotes.md. Write up what you find for the team. That is all for this session.

- `commit_and_sync` `{}`
  → Everything is up to date.

- `Read` `{"file_path":"<demo>/user-a/notes/load-test.md"}`
  → (read the file)

- `Read` `{"file_path":"<demo>/user-a/notes/vendor-quotes.md"}`
  → (read the file)

- `get_my_attention` `{}`
  → Nothing needs you right now.

- `check_before_research` `{"query":"vector database choice","tags":["vector-database","pgvector"]}`
  → No one has researched this yet. Be the first. (create_new)

- `create_topic` `{"title":"Vector database choice","summary":"Which vector database the team should use for support-article search, based on our 2026-11-18 pgvector load test and 2026-11-20 vendor quotes. Recommendation: stay on existing Postgres with pgvector at current scale.","tags":["vector-database","pgvector","cost"]}`
  → Created topics/vector-database-choice.md, owned by @user-a.

- `add_finding` `{"slug":"vector-database-choice","text":"pgvector on Postgres 17 (768 dims, our support articles): 500k rows -> p95 18 ms, recall@10 0.97; 2M rows -> p95 41 ms, recall@10 0.96. Nothing was tested above 2M rows.","confidence":"high","sources":["notes/load-test.md (load test, 2026-11-18)"]}`
  → Added a high finding to topics/vector-database-choice.md.

- `add_finding` `{"slug":"vector-database-choice","text":"Quotes at 2M vectors: managed service A $1,150/mo; managed service B $980/mo with a 12-month commitment; existing Postgres about $340/mo, though it already runs other workloads, so that figure is not purely incremental cost (and may rise if vector load needs more capacity).","confidence":"medium","sources":["notes/vendor-quotes.md (vendor quotes, 2026-11-20`
  → Added a medium finding to topics/vector-database-choice.md.

- `add_finding` `{"slug":"vector-database-choice","text":"Cost gap at 2M vectors: Postgres is about $640-$810/mo cheaper than the managed options ($7.7k-$9.7k/yr), even before counting that the Postgres cost is shared. Managed services were not load-tested by us, so we have no latency or recall comparison against pgvector.","confidence":"medium","sources":["notes/vendor-quotes.md","notes/load-test.md"]}`
  → Added a medium finding to topics/vector-database-choice.md.

- `update_topic` `{"slug":"vector-database-choice","section":"TL;DR","content":"**Recommendation: use pgvector on our existing Postgres.** At 2M rows it measured p95 41 ms and recall@10 0.96, and it is the cheapest option (about $340/mo, shared, vs $980-$1,150/mo for managed services A and B). Caveats: we only tested up to 2M rows, we did not benchmark the managed services, and we have not checked the effect on the`
  → Updated TL;DR of topics/vector-database-choice.md: 1 line added, 1 removed.

- `update_topic` `{"slug":"vector-database-choice","section":"Open Questions","content":"- What is our growth forecast? Latency was not tested above 2M rows.\n- What is the latency/recall requirement? 41 ms p95 may or may not be acceptable.\n- Can the shared Postgres absorb vector load alongside its other workloads, or do we need a replica or bigger instance (which raises the $340/mo)?\n- How would managed services`
  → Updated Open Questions of topics/vector-database-choice.md: 4 lines added, 1 removed.

> Wrapping up: I'm syncing the write-up so the team can see it.

- `commit_and_sync` `{"message":"Add vector database choice topic: recommend pgvector"}`
  → Synced: sent 1 commit, received 0 commits.

> I recommend using pgvector on our existing Postgres. I wrote this up as the Lore topic `vector-database-choice` and synced it to the team.
>
> - **Performance:** In your load test, 500k rows gave p95 18 ms and recall@10 0.97. At 2M rows it gave p95 41 ms and recall@10 0.96.
> - **Cost:** Our Postgres is about $340/mo. Managed service A is $1,150/mo, and B is $980/mo with a 12-month commitment. That makes Postgres roughly $640–$810/mo cheaper.
> - **Shared cost:** The $340 covers other workloads too, so it isn't all extra cost for vectors.
>
> Several things are still unknown, and I listed them as open questions in the topic:
> - **Scale:** We didn't test above 2M rows, so I don't know how latency behaves past that.
> - **Managed services:** We only have their prices. Nobody has measured their latency or recall on our data.
> - **Shared Postgres:** I don't know whether it can take the vector load alongside its other work. If it needs more capacity, the $340 goes up.
> - **Requirements:** I don't know our latency target or growth forecast, so I can't say whether 41 ms p95 is acceptable.
>
> I'd revisit the choice if we expect to grow well beyond 2M vectors or need latency under about 40 ms p95.

## Flow B: User B asks about the same subject

**user-b:** Which vector database should we use? We expect about five million rows by spring.

- `commit_and_sync` `{}`
  → Synced: sent 0 commits, received 1 commit.

- `check_before_research` `{"query":"vector database selection","tags":["vector-database"]}`
  → "Vector database choice" by @user-a covers this (reviewed 2026-11-25). Read it instead of researching again. (read_existing)

- `read_topic` `{"slug":"vector-database-choice"}`
  → Vector database choice: active, owned by @user-a, 0 open questions.

- `get_my_attention` `{}`
  → Nothing needs you right now.

> **Short answer:** Start with pgvector on the existing Postgres, but 5M rows is outside what we've tested, so treat that as provisional. This comes from @user-a's topic "Vector database choice" (reviewed 2026-11-25).
>
> **What the team has measured**
> - **Latency and recall:** pgvector on Postgres 17 (768 dims, our support articles) gave p95 18 ms and recall@10 0.97 at 500k rows. At 2M rows it gave p95 41 ms and recall@10 0.96.
> - **Cost at 2M vectors:**
>   - Existing Postgres: about $340/mo. This is shared with other workloads, so it isn't purely incremental.
>   - Managed service A: $1,150/mo.
>   - Managed service B: $980/mo, with a 12-month commitment.
>
> **Why 5M is a gap**
> - **Latency:** p95 rose from 18 ms to 41 ms between 500k and 2M rows. At 5M it will probably be higher, but we have no measurement. Don't assume it stays near 41 ms.
> - **Cost:** The $340/mo figure may rise if the shared Postgres needs a bigger instance or a replica. Nobody has checked how vector load affects the other workloads on it.
> - **Managed services:** They were priced but never benchmarked. We can't say whether they would be faster or more accurate than pgvector on our data.
> - **Missing requirement:** The topic doesn't record a latency or recall target. Its own guidance is to revisit if we expect well beyond 2M vectors or need p95 below about 40 ms. Five million rows meets the first condition.
>
> **Suggested next step:** Re-run the load test at 5M rows, and ideally at 10M to leave some headroom. Include the effect on the other Postgres workloads. If p95 or cost is unacceptable at that size, benchmark managed service B (the cheaper one) on the same data.
>
> I don't own that topic, so I can't edit it. I can leave @user-a a question asking whether a 5M-row load test is planned, and note the spring growth forecast and the latency target. Want me to do that?

**user-b:** Yes please, ask. That is all for today.

- `ask_question` `{"slug":"vector-database-choice","text":"We expect about 5M rows by spring, but the pgvector load test only went up to 2M rows (p95 41 ms, recall@10 0.96). Is a load test at 5M (and ideally 10M) planned, including the effect on the other workloads on the shared Postgres? Also, what latency/recall target should we hold it to?","context":"User B asked which vector database to use. The topic recommend`
  → Asked Q-0001 on "Vector database choice". @user-a will see it.

- `commit_and_sync` `{"message":"Asked @user-a about 5M-row load test for vector-database-choice"}`
  → Synced: sent 1 commit, received 0 commits.

> I left @user-a the question as Q-0001 on "Vector database choice" and synced it, so they'll see it at the start of their next session. It asks whether a load test at 5M rows (ideally 10M) is planned, including the effect on the shared Postgres. It also asks what latency and recall target we should hold it to.
>
> Until they answer, treat pgvector as the provisional pick. See you next time.

## Flow C: the question reaches User A's next session

**user-a:** Morning! Anything I should know about?

- `commit_and_sync` `{}`
  → Synced: sent 0 commits, received 1 commit.

- `get_my_attention` `{}`
  → Waiting for you: 1 new question.

> Morning! I synced Lore and found one thing waiting for you.
>
> **Q-0001 from User B** is on your topic `vector-database-choice` (normal priority, opened today). User B asks:
> - Is a load test at 5M rows, and ideally 10M, planned? The team expects about 5M rows by spring. The pgvector test only went up to 2M, with p95 at 41 ms and recall@10 at 0.96.
> - Would that test include the effect on the other workloads on the shared Postgres?
> - What latency and recall target should the test be held to?
>
> User B also points out that p95 rose from 18 ms at 500k rows to 41 ms at 2M, so 5M is untested. Managed services A and B were priced but never benchmarked. They may need a test if pgvector misses the target at 5M.
>
> Nothing else is pending, and no topics of yours are stale.
>
> I haven't acknowledged the question yet. I can do that and then read the topic, so we can draft an answer. The latency and recall target and whether a 5M test is planned are decisions for you, so I'd need your input on those. Want me to go ahead?

**user-a:** I ran another test, the results are in notes/load-test-2.md. Please answer it with that. That is all for now.

- `Read` `{"file_path":"<demo>/user-a/notes/load-test-2.md"}`
  → (read the file)

- `read_topic` `{"slug":"vector-database-choice"}`
  → Vector database choice: active, owned by @user-a, 1 open question.

- `acknowledge_question` `{"id":"Q-0001"}`
  → Acknowledged Q-0001.

- `add_finding` `{"slug":"vector-database-choice","text":"Second load test (2026-11-24, same setup, HNSW index): 5M rows -> p95 69 ms, recall@10 0.95; 6M rows -> p95 78 ms, recall@10 0.95. Recall holds, but p95 keeps rising with size (41 ms at 2M, 69 ms at 5M), so the spring target of about 5M rows is about 1.7x the 2M latency. The notes do not say whether other workloads ran on the Postgres during the test, so th`
  → Added a medium finding to topics/vector-database-choice.md.

- `update_topic` `{"slug":"vector-database-choice","section":"TL;DR","content":"**Recommendation: use pgvector on our existing Postgres, provided the latency target is above roughly 70-80 ms p95 at the expected scale.** Measured p95 / recall@10: 2M rows 41 ms / 0.96; 5M rows 69 ms / 0.95; 6M rows 78 ms / 0.95. It is the cheapest option (about $340/mo at 2M vectors, shared, vs $980-$1,150/mo for managed services A a`
  → Updated TL;DR of topics/vector-database-choice.md: 1 line added, 1 removed.

- `update_topic` `{"slug":"vector-database-choice","section":"Open Questions","content":"- What is our growth forecast beyond spring? About 5M rows is expected by spring and is now tested (p95 69 ms); 10M is untested.\n- What is the latency/recall requirement? 69 ms p95 at 5M may or may not be acceptable; recall@10 of 0.95 holds up to 6M.\n- Can the shared Postgres absorb vector load alongside its other workloads, `
  → Updated Open Questions of topics/vector-database-choice.md: 4 lines added, 4 removed.

- `resolve_question` `{"id":"Q-0001","status":"answered","answered_in":"Findings"}`
  → Resolved Q-0001: answered in "Findings".

- `commit_and_sync` `{"message":"Answer Q-0001 with 5M/6M load test results"}`
  → Synced: sent 1 commit, received 0 commits.

> I answered Q-0001 using your new test, and the update is synced to the team.
>
> **What the new test shows:** at 5M rows p95 was 69 ms with recall@10 of 0.95. At 6M rows p95 was 78 ms with the same recall. Recall holds, but latency keeps rising with size. It was 41 ms at 2M, so 5M is about 1.7 times slower.
>
> **What I changed in `vector-database-choice`:**
> - I added a medium-confidence finding with the 5M and 6M results, sourced to `notes/load-test-2.md`.
> - I updated the TL;DR. It now recommends pgvector as long as the latency target is above roughly 70–80 ms p95 at the expected scale.
> - I revised the Open Questions to match.
> - I marked Q-0001 answered.
>
> **What the test doesn't answer, which I said in the topic:**
> - **10M rows:** not tested.
> - **Shared Postgres:** the notes don't say whether other workloads were running during the test, so their effect is still unmeasured.
> - **Latency and recall target:** this is still your call. I didn't make one up, so User B's question about it is only partly answered.
> - **Managed services A and B:** they are still unbenchmarked, and their prices were quoted at 2M vectors.
>
> If you pick a target, I can add it to the topic.

## And back: User B sees the answer

**user-b:** Did I get an answer to my question about vector databases?

- `commit_and_sync` `{}`
  → Synced: sent 0 commits, received 1 commit.

- `get_pending_questions` `{"slug":"vector-database-choice"}`
  → No pending questions.

- `read_topic` `{"slug":"vector-database-choice"}`
  → Vector database choice: active, owned by @user-a, 0 open questions.

> Yes. Your question about the 5M-row load test (Q-0001) was answered. @user-a ran a second load test on 2026-11-24 and added the results to the `vector-database-choice` topic. The topic was reviewed on 2026-11-25.
>
> **Results at larger sizes** (768 dims, HNSW index):
> - 5M rows: p95 latency 69 ms, recall@10 0.95
> - 6M rows: p95 latency 78 ms, recall@10 0.95
>
> For comparison, the first test gave 41 ms p95 and 0.96 recall at 2M rows. Recall holds as the table grows, but latency keeps rising. At the expected spring size of about 5M rows, latency is roughly 1.7x what it was at 2M.
>
> **Recommendation:** use pgvector on the existing Postgres, as long as your latency target is above about 70–80 ms p95. It costs about $340/mo, against $980–$1,150/mo for managed services A and B. Those prices were quoted at 2M vectors, not 5M. The Postgres figure is also shared with its other workloads, so it isn't purely incremental.
>
> **Still open:**
> - Nobody has defined the latency and recall target. If it's below about 70 ms p95 at 5M, the recommendation needs revisiting.
> - Nobody has tested 10M rows.
> - The effect on the other workloads sharing that Postgres hasn't been measured in either test.
> - Managed services A and B haven't been benchmarked, so only their prices are known.
