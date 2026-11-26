# Notifications

`lore notify` tells people in Slack what is new for them. A scheduled job runs it; there is
no server. It is off until you set it up, and it is the only part of Lore that sends
anything anywhere but your git remote.

| What happened | Who hears of it |
|---|---|
| a question was asked on a topic | its owner and co-owners, until one of them has acknowledged it |
| a question has waited longer than `question_sla_days` | its owner and co-owners |
| a question was answered, or closed without an answer | whoever asked it |
| a topic went stale | its owner and co-owners |

Each person gets one message per run with everything that is new for them, and hears of
each thing once. Nobody is told what they did themselves. What nobody looks after is posted
under that name.

## Set up Slack

1. Create an app at <https://api.slack.com/apps> ("From scratch"), in your workspace.
2. Under *Incoming Webhooks*, turn them on and add one to the channel you want.
3. Copy its address. **It is a password:** whoever has it can post to the channel. Keep it
   out of `lore.config.yaml`, which is shared; `lore lint` and `lore sync` refuse it there.

See what would be sent, without sending it and without an address:

```sh
lore notify --dry-run --since 2w
```

## Run it in GitHub Actions

1. Copy [examples/github-actions.yml](../examples/github-actions.yml) to
   `.github/workflows/lore-notify.yml` in the repository of your workspace. Put the place
   of your copy of Lore where it says `YOUR-ORG`.
2. Add the address as a secret called `LORE_SLACK_WEBHOOK` (*Settings, Secrets and
   variables, Actions*).
3. Run it once from the *Actions* tab. The first run only tells what happened during the
   last day, and takes everything else as known.

If the workspace is in a folder of the repository, set
`defaults: { run: { working-directory: <folder> } }` for the job, and put the folder before
`.lore/notified.json`.

## Run it on a computer

Any scheduler will do. With cron, keep the address in a file that only you can read:

```sh
mkdir -p ~/.config/lore
touch ~/.config/lore/notify.env
chmod 600 ~/.config/lore/notify.env
# then write LORE_SLACK_WEBHOOK=<address> into it with an editor
```

```
PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin
0 9 * * 1-5  cd ~/team-lore && set -a && . ~/.config/lore/notify.env && lore sync && lore notify
```

Run it in one place only. Each place has its own memory, in `.lore/notified.json`, so two
of them tell everything twice. A lost memory is harmless: the next run tells what happened
during the last day (`--since` changes that).

`lore notify` exits with 1 when Slack did not take a message, so that the job shows it. The
next run sends what is missing.

## The weekly digest

```sh
lore digest --send
```

posts new topics, updated topics and questions still waiting, for the last seven days
(`--since 2w` for longer). The job above does it on Mondays. Nothing is posted when nothing
happened.

## Settings

In `lore.config.yaml`:

```yaml
members:
  - handle: user-a
    name: User A
    slack: U012AB3CD                  # mentions them; without it, their name is written
notifications:
  mute:
    user-d: all                           # tells user-d nothing
    user-b: [bigquery-cost-optimization]  # tells user-b nothing about this topic
  link: http://localhost:5673/topics/{slug}
```

A Slack member id is in a person's Slack profile, under *Copy member ID*.

Links lead to the file on GitHub, GitLab or Bitbucket when the git remote is there. For
another host, set `link` to an address with `{path}` (`topics/redis.md`) or `{slug}`
(`redis`) in it. The example above leads to the viewer, for people who have `lore web`
running.

## What Slack gets to see

Titles of topics, names of people, the beginning of questions (up to 200 characters),
sections that hold answers, dates, and links. Not the text of topics, apart from their
summaries in the digest. Text that looks like a secret is left out. Messages go to
`hooks.slack.com` and nowhere else.
