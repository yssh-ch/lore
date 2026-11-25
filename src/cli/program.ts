import { join } from 'node:path';
import { Command, CommanderError } from 'commander';
import {
  acknowledgeQuestion,
  addFinding,
  askQuestion,
  checkBeforeResearch,
  commitAndSync,
  createTopic,
  getMyAttention,
  getStatus,
  indexAfterWrite,
  initWorkspace,
  installAgentInstructions,
  lintWorkspace,
  listQuestions,
  listTopics,
  logCall,
  makeDigest,
  notify,
  openWorkspace,
  readTopic,
  reindex,
  resolveQuestion,
  reviewTopic,
  type Surroundings,
  searchTopics,
  sendDigest,
  topicHistory,
  updateTopic,
  whoAmI,
} from '../core/index.js';
import { LoreError } from '../schemas/errors.js';
import type {
  AddFindingInput,
  AskInput,
  ListQuestionsInput,
  ListTopicsInput,
} from '../schemas/inputs.js';
import { startViewer } from '../web/index.js';
import {
  formatAttention,
  formatCheck,
  formatFinding,
  formatHistory,
  formatInit,
  formatInstall,
  formatLint,
  formatList,
  formatNotify,
  formatOutcome,
  formatQuestions,
  formatRead,
  formatSearch,
  formatStatus,
  formatSync,
  makeStyle,
  type Style,
  safe,
  safeDeep,
} from './format.js';

export interface CliIo {
  /** Version of the package. */
  version: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  now: () => Date;
  stdout: { write(text: string): unknown; isTTY?: boolean };
  stderr: { write(text: string): unknown; isTTY?: boolean };
  /** What was piped in. Null when standard input is a terminal. */
  readInput: () => Promise<string | null>;
  /** Opens a file in the user's editor. Null when there is no one to edit it. */
  edit: ((path: string) => void) | null;
  /** Resolves when the user wants a command that keeps running to stop. */
  stopped: () => Promise<void>;
}

const collect = (value: string, all: string[]) => [...all, value];
const commaList = (value: string) =>
  value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

interface Outcome {
  exitCode: number;
  /** Name of the command that ran, once it is known. */
  command: string;
  result: unknown;
  surroundings: Surroundings;
}

function buildProgram(io: CliIo, outcome: Outcome): Command {
  const program = new Command('lore')
    .description('Shared research memory for teams that use AI. Plain markdown, plain git.')
    .version(io.version, '-V, --version', 'show the version')
    .option('--json', 'print machine-readable JSON')
    .option('--verbose', 'say what is going on, on standard error')
    .exitOverride()
    .configureOutput({
      writeOut: (text) => io.stdout.write(text),
      writeErr: (text) => io.stderr.write(text),
    });

  program.hook('preAction', (_, command) => {
    outcome.command = command.name();
    if (program.opts<{ verbose?: boolean }>().verbose) {
      outcome.surroundings = { ...io, env: { ...io.env, LORE_VERBOSE: '1' } };
    }
  });
  const here = () => outcome.surroundings;
  const json = () => program.opts<{ json?: boolean }>().json === true;
  const style = makeStyle(useColor(io));
  const print = <T>(result: T, format: (result: T, style: Style) => string) => {
    outcome.result = result;
    io.stdout.write(
      json() ? `${JSON.stringify(result, null, 2)}\n` : `${format(safeDeep(result), style)}\n`,
    );
  };

  program
    .command('init')
    .description('set up a Lore workspace in this directory')
    .option('--workspace <name>', 'workspace name (default: directory name)')
    .option('--handle <handle>', 'your member handle')
    .action((options: { workspace?: string; handle?: string }) => {
      print(initWorkspace(here(), options), formatInit);
    });

  program
    .command('whoami')
    .description('show who Lore thinks you are')
    .action(() => print(whoAmI(openWorkspace(here())), ({ message }) => message));

  program
    .command('new')
    .description('create a topic; you become its owner')
    .argument('<title>')
    .option('--summary <text>', 'one-paragraph abstract', '')
    .option('--tags <a,b>', 'comma-separated tags', commaList, [])
    .option('--related <a,b>', 'comma-separated slugs of related topics', commaList, [])
    .option('--no-edit', 'do not open the topic in $EDITOR')
    .action(
      (
        title: string,
        { edit, ...options }: { summary: string; tags: string[]; related: string[]; edit: boolean },
      ) => {
        const ws = openWorkspace(here());
        const result = createTopic(ws, { title, ...options });
        print(result, formatOutcome);
        if (edit && io.edit && !json()) {
          io.edit(join(ws.root, result.path));
          indexAfterWrite(ws, result.path);
        }
      },
    );

  program
    .command('search')
    .description('find topics by the words in them')
    .argument('<query>')
    .option('--limit <number>', 'how many topics to show (default: 10)', Number)
    .option('--owner <handle>', 'topics this member owns or co-owns')
    .option('--tag <tag>')
    .option('--status <status>', 'draft, active, stable, stale or archived')
    .option('--stale', 'only topics that need re-verifying')
    .action((query: string, { limit, ...filters }: ListTopicsInput & { limit?: number }) => {
      print(searchTopics(openWorkspace(here()), { query, limit, filters }), formatSearch);
    });

  program
    .command('check')
    .description('before you research something: has someone already done it?')
    .argument('<query>')
    .option('--tags <a,b>', 'comma-separated tags the research would have', commaList, [])
    .action((query: string, { tags }: { tags: string[] }) => {
      print(checkBeforeResearch(openWorkspace(here()), { query, tags }), formatCheck);
    });

  program
    .command('read')
    .description('show a topic')
    .argument('<slug>')
    .action((slug: string) => print(readTopic(openWorkspace(here()), { slug }), formatRead));

  program
    .command('list')
    .description('list topics')
    .option('--owner <handle>', 'topics this member owns or co-owns')
    .option('--tag <tag>')
    .option('--status <status>', 'draft, active, stable, stale or archived')
    .option('--stale', 'only topics that need re-verifying')
    .action((options: ListTopicsInput) => {
      print(listTopics(openWorkspace(here()), options), formatList);
    });

  program
    .command('finding')
    .description('add a dated finding to a topic you own')
    .argument('<slug>')
    .argument('<text>')
    .option('--confidence <level>', 'high, medium, low or unverified')
    .option('--source <source>', 'URL or "Title — URL"; repeat for several', collect, [])
    .action(
      (
        slug: string,
        text: string,
        options: { confidence: AddFindingInput['confidence']; source: string[] },
      ) => {
        const { confidence, source: sources } = options;
        print(
          addFinding(openWorkspace(here()), { slug, text, confidence, sources }),
          formatFinding,
        );
      },
    );

  program
    .command('update')
    .description('replace a section of a topic you own')
    .argument('<slug>')
    .argument('<section>', 'for example "TL;DR"')
    .argument('[content]', 'new content (default: standard input)')
    .action(async (slug: string, section: string, text?: string) => {
      // Nothing piped in is not a request to empty the section; "" as an argument is.
      const content = text ?? ((await io.readInput()) || undefined);
      print(
        updateTopic(openWorkspace(here()), { slug, section, content: content as string }),
        formatOutcome,
      );
    });

  program
    .command('ask')
    .description("add a question to anyone's topic")
    .argument('<slug>')
    .argument('<question>')
    .option('--context <text>', 'why you are asking')
    .option('--priority <level>', 'low, normal or high')
    .action((slug: string, text: string, options: Pick<AskInput, 'context' | 'priority'>) => {
      print(askQuestion(openWorkspace(here()), { slug, text, ...options }), formatOutcome);
    });

  program
    .command('questions')
    .description('list questions that are waiting for an answer')
    .option('--mine', 'only on topics you own or co-own')
    .option('--topic <slug>', 'only on this topic')
    .option('--status <status>', 'open, acknowledged, answered or wontfix')
    .action(
      (options: { mine?: boolean; topic?: string; status?: ListQuestionsInput['status'] }) => {
        const { mine, topic: slug, status } = options;
        print(listQuestions(openWorkspace(here()), { mine, slug, status }), formatQuestions);
      },
    );

  program
    .command('ack')
    .description('tell the asker that you have seen a question and will look into it')
    .argument('<Q-id>')
    .action((id: string) =>
      print(acknowledgeQuestion(openWorkspace(here()), { id }), formatOutcome),
    );

  program
    .command('resolve')
    .description('close a question: say where it is answered, or why it will not be')
    .argument('<Q-id>')
    .option('--in <section>', 'section of the topic that holds the answer')
    .option('--wontfix <reason>', 'why it will not be answered, in one line')
    .action((id: string, { in: answered_in, wontfix: reason }: Record<string, string>) => {
      const status = reason === undefined ? 'answered' : 'wontfix';
      print(
        resolveQuestion(openWorkspace(here()), { id, status, answered_in, reason }),
        formatOutcome,
      );
    });

  program
    .command('attention')
    .description('what is waiting for you: questions on your topics, and stale topics')
    .action(() => print(getMyAttention(openWorkspace(here())), formatAttention));

  program
    .command('review')
    .description('confirm that a topic you own is still accurate')
    .argument('<slug>')
    .action((slug: string) => print(reviewTopic(openWorkspace(here()), { slug }), formatOutcome));

  program
    .command('sync')
    .description("commit your Lore changes, receive your teammates' work and send yours")
    .option('-m, --message <text>', 'what you did, for the commit message')
    .action(({ message }: { message?: string }) => {
      const result = commitAndSync(openWorkspace(here()), { message });
      print(result, formatSync);
      outcome.exitCode = result.ok ? 0 : 1;
    });

  program
    .command('history')
    .description('show who changed a topic and when')
    .argument('<slug>')
    .option('--limit <number>', 'how many commits to show (default: 20)', Number)
    .action((slug: string, { limit }: { limit?: number }) => {
      print(topicHistory(openWorkspace(here()), { slug, limit }), formatHistory);
    });

  program
    .command('status')
    .description('the team at a glance: who looks after what, and what needs attention')
    .action(() => print(getStatus(openWorkspace(here())), formatStatus));

  program
    .command('digest')
    .description('what changed lately and what waits for an answer, as markdown')
    .option('--since <span>', 'for example 7d, 2w or 2026-11-18 (default: 7d)')
    .option('--write', 'save it in digests/ instead of printing it')
    .option('--send', 'post it to Slack instead of printing it')
    .action(async ({ send, ...options }: { since?: string; write?: boolean; send?: boolean }) => {
      const ws = openWorkspace(here());
      if (send) {
        const result = await sendDigest(ws, options);
        print(result, ({ message }) => message);
        outcome.exitCode = result.ok ? 0 : 1;
        return;
      }
      print(makeDigest(ws, options), ({ path, message, markdown }) =>
        path === null ? markdown.trimEnd() : message,
      );
    });

  program
    .command('notify')
    .description('tell people in Slack what is new for them; meant for a scheduled job')
    .option('--dry-run', 'show what would be sent, and send nothing')
    .option('--since <span>', 'how far back the first run looks (default: 1d)')
    .action(async ({ dryRun, since }: { dryRun?: boolean; since?: string }) => {
      const result = await notify(openWorkspace(here()), { since, dry_run: dryRun });
      print(result, formatNotify);
      outcome.exitCode = result.ok ? 0 : 1;
    });

  program
    .command('web')
    .description('browse the workspace in your browser, on this computer only')
    .option('--port <number>', 'where to serve it (default: 5673; 0 picks a free one)', Number)
    .action(async ({ port }: { port?: number }) => {
      const viewer = await startViewer(here(), { port });
      const { url } = viewer;
      print({ message: `Lore is at ${url}`, url }, ({ message }, { dim }) =>
        [message, dim('It only reads, and only answers on this computer. Ctrl-C stops it.')].join(
          '\n',
        ),
      );
      await io.stopped();
      await viewer.close();
    });

  program
    .command('lint')
    .description('check every topic and question; exits with 1 when there are errors')
    .action(() => {
      const result = lintWorkspace(openWorkspace(here()));
      print(result, formatLint);
      outcome.exitCode = result.ok ? 0 : 1;
    });

  program
    .command('reindex')
    .description('rebuild the disposable index from the files')
    .action(() => print(reindex(openWorkspace(here())), ({ message }) => message));

  program
    .command('install-agent-instructions')
    .description('set up AI assistants: CLAUDE.md, AGENTS.md, .mcp.json and a Claude Code skill')
    .action(() => print(installAgentInstructions(openWorkspace(here())), formatInstall));

  return program;
}

function useColor(io: CliIo): boolean {
  return io.stdout.isTTY === true && !io.env.NO_COLOR && io.env.TERM !== 'dumb';
}

/**
 * Text such as "- a bullet" is not an option. Every command takes its free text
 * last, so it can move behind "--", where nothing is read as an option.
 */
function protectText(argv: string[]): string[] {
  if (argv.includes('--')) return argv;
  const isText = (arg: string, index: number) =>
    /^-\s/.test(arg) && !(argv[index - 1] ?? '').startsWith('-');
  const text = argv.filter(isText);
  if (text.length === 0) return argv;
  return [...argv.filter((arg, index) => !isText(arg, index)), '--', ...text];
}

/**
 * Run one CLI invocation and return its exit code: 0 for success, 1 for an error
 * or a result that is not good, 2 for a defect in Lore.
 */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const outcome: Outcome = { exitCode: 0, command: '', result: undefined, surroundings: io };
  const started = performance.now();
  const log = (error?: unknown) => {
    if (outcome.command === '') return;
    const { result, surroundings } = outcome;
    logCall(surroundings, 'cli', outcome.command, { started, result, error });
  };
  try {
    await buildProgram(io, outcome).parseAsync(protectText(argv), { from: 'user' });
    log();
    return outcome.exitCode;
  } catch (error) {
    if (error instanceof CommanderError) return error.exitCode;
    log(error);
    const known = error instanceof LoreError;
    const code = known ? error.code : 'UNEXPECTED';
    const message = error instanceof Error ? error.message : String(error);
    if (argv.includes('--json')) {
      io.stdout.write(`${JSON.stringify({ error: { code, message } }, null, 2)}\n`);
    } else if (known) {
      io.stderr.write(`${safe(message)} (${code})\n`);
    } else {
      const stack = outcome.surroundings.env.LORE_VERBOSE && error instanceof Error && error.stack;
      const hint = 'This is a defect in Lore. Details are in .lore/lore.log; --verbose shows them.';
      io.stderr.write(`Unexpected error: ${safe(message)}\n${stack ? safe(stack) : hint}\n`);
    }
    return known ? 1 : 2;
  }
}
