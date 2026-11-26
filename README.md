# Lore

A shared, versioned, markdown-based research memory for teams where everyone uses
AI. One topic per file, one owner per topic, plain git underneath.

1. **Check first.** Before researching, your AI asks Lore whether someone already has.
2. **Read or contribute.** If so, it answers from that topic. If not, it creates one, with sources.
3. **Ask.** Teammates leave questions on a topic without touching it.
4. **Fold in.** The owner's AI sees them in its next session and answers them in the topic.

No server, no accounts, no database: a git repository of markdown, a command line
tool, and a small local MCP server for AI assistants. If you like, a scheduled job tells
people in Slack what waits for them.

**Status:** milestones M0 to M8 of [PRODUCT_SPEC.md](PRODUCT_SPEC.md).

## Quickstart

You need [Node](https://nodejs.org) 20 or newer, git, and an AI assistant that speaks MCP, such
as Claude Code. Lore is not on npm yet, so install it from a copy of this repository:

```sh
git clone <this repository> lore && cd lore
npm install              # also builds it
npm install -g .         # puts lore and lore-mcp on your PATH
lore --version
```

Do not use `npx lore-cli`: that name belongs to an unrelated package on npm.

### Set up a workspace, once per team

```sh
mkdir team-lore && cd team-lore
lore init                        # git repository, config, folders
lore install-agent-instructions  # CLAUDE.md, AGENTS.md, .mcp.json and a Claude Code skill
```

Add your teammates under `members` in `lore.config.yaml`, then share it:

```sh
git remote add origin <url of an empty repository>
lore sync
```

### Join a workspace, each teammate

```sh
git clone <url of the workspace> team-lore && cd team-lore
lore whoami
```

Lore recognizes you by your git name or email. If it does not, add yourself under
`members` in `lore.config.yaml` and try again:

```yaml
  - handle: user-b
    name: User B                # as in: git config user.name
    email: user-b@example.com   # as in: git config user.email
```

```sh
lore sync                        # shares your entry and brings you up to date
claude                           # or another assistant, started in this folder
```

Claude Code asks once whether to use the `lore` server in `.mcp.json`. Allow it, and say:

> Anything I should know about?

Then work as you always do. Ask it to research something, and it checks what the team
knows first. Ask about a colleague's topic, and it answers from there and offers to
leave a question. Say that you are done, and it shares your work.

### Without an AI

```sh
lore check "which vector database"     # has anyone researched this?
lore new "Vector databases" --summary "Which one to use, and when Postgres is enough."
lore finding vector-databases "pgvector was fast enough up to two million rows." \
  --confidence high --source "Load test — https://example.com/load-test"
lore read vector-databases
lore ask vector-databases "And beyond that?"
lore sync
```

### In a browser

```sh
lore web
```

Topics, questions and the team at a glance, with search, at <http://localhost:5673>. It
only reads, and only your computer can open it.

### In Slack

```sh
lore notify --dry-run --since 2w    # what people would be told
```

A scheduled job can tell each person in Slack what is new for them, and post a digest every
week: [docs/notifications.md](docs/notifications.md).

## Commands

| Command | What it does |
|---|---|
| `lore check "<query>" [--tags a,b]` | before you research: read it, ask its owner, or create it |
| `lore search "<query>" [--limit --owner --tag --status --stale]` | find topics by the words in them |
| `lore list [--owner --tag --status --stale]` | list topics |
| `lore read <slug>` | show a topic and the open questions on it |
| `lore new "<title>" [--summary --tags --related]` | create a topic you own, and open it in `$EDITOR` |
| `lore finding <slug> "<text>" --confidence <level> --source <source>` | add a dated finding to a topic you own |
| `lore update <slug> "<section>" ["<content>"]` | replace a section of a topic you own |
| `lore review <slug>` | confirm a topic you own is still accurate |
| `lore ask <slug> "<question>" [--context --priority]` | add a question to anyone's topic |
| `lore questions [--mine --topic --status]` | list questions waiting for an answer |
| `lore ack <Q-id>` | tell the asker you have seen it |
| `lore resolve <Q-id> --in "<section>"` or `--wontfix "<reason>"` | say where it is answered, or why it will not be |
| `lore attention` | what is waiting for you |
| `lore sync [-m "<message>"]` | commit your Lore changes, receive your teammates' work and send yours |
| `lore status` | the team at a glance: who looks after what, and what needs attention |
| `lore digest [--since 7d] [--write] [--send]` | what changed lately and what waits for an answer; `--send` posts it to Slack |
| `lore notify [--dry-run] [--since 1d]` | tell people in Slack what is new for them |
| `lore history <slug>` | who changed a topic and when |
| `lore web [--port <number>]` | browse the workspace in your browser; Ctrl-C stops it |
| `lore lint` | check every topic and question; exits with 1 on errors |
| `lore whoami` | show who Lore thinks you are |
| `lore init` | set up a workspace in this directory |
| `lore install-agent-instructions` | set up AI assistants for the workspace |
| `lore reindex` | rebuild the disposable index |

Add `--json` to any command for scripting, and `--verbose` to see what it does.
`.lore/lore.log` notes which calls were made, how they went and how long they took. It
stays on your computer.

## Settings

| Where | What |
|---|---|
| `LORE_USER` | your handle, if git does not identify you |
| `LORE_WORKSPACE` | the workspace, if your AI works in another folder |
| `LORE_SLACK_WEBHOOK` | where notifications go; a password, so never in a file you share |
| `lore.config.yaml` | members, when topics go stale, how strict lint is, which branch to sync, who mutes what |
| `templates/` | what new topics and questions look like |

For an assistant other than Claude Code, add `lore-mcp` as an MCP server over stdio. The
instructions it needs are in `AGENTS.md`.

## More

- [docs/workflow.md](docs/workflow.md): how teams work with Lore, and what not to put in it
- [docs/notifications.md](docs/notifications.md): Slack messages and the weekly digest
- [docs/mcp-tools.md](docs/mcp-tools.md): the tools an AI sees
- [docs/claude-code-demo.md](docs/claude-code-demo.md) and
  [docs/claude-code-eval.md](docs/claude-code-eval.md): Claude Code using them, recorded
- [docs/agent-eval.md](docs/agent-eval.md): checking that an assistant follows the workflow
- [docs/decisions.md](docs/decisions.md): choices the spec left open

## Develop

```sh
npm test              # builds, then runs everything
npm run lint          # code style; `npm run format` fixes it
npm run typecheck
npm run demo:m8       # walkthroughs in throwaway folders: m0 to m8
npm run demo:claude   # real Claude Code sessions (uses your login)
npm run eval:claude   # the same, checking what install-agent-instructions sets up
npm run docs          # regenerates docs/mcp-tools.md
npm run bench         # search and check on 5,000 topics
```

```
src/core/       all business logic
src/store/      files, frontmatter, git, index
src/schemas/    zod schemas and error codes
src/cli/        thin wrapper over core
src/mcp/        thin wrapper over core
src/web/        thin wrapper over core: the viewer
src/templates/  files that Lore writes
test/fixtures/  a 34-topic workspace, a seeded bad one, and golden files
```

`test/architecture.test.ts` enforces the layering. Golden files are updated with
`npx vitest run -u`; read the diff before committing it.
