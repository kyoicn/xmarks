# xmarks

Capture, organize, and summarize your X (Twitter) bookmarks — **no paid API required**.

`xmarks` drives a browser with *your own* logged-in X session (the same free path
the X web app uses), stores every bookmark locally as JSON, and turns the new
ones into a dated Markdown digest plus a searchable HTML dashboard.

**Your daily workflow:** browse X and bookmark freely → a scheduled
`xmarks capture` quietly collects new bookmarks in the background → whenever you
like, run `xmarks analyze` (or ask your favorite AI assistant to read
`~/.xmarks/store.json`) to get everything clustered and summarized.

## How it works

- `xmarks login` opens a real browser window once. You log in to X normally
  (2FA included). The tool detects which handle you signed in as and files the
  session under `accounts/<handle>/` — no cookies to paste, no tokens to
  manage. Log in again with a different account to add it; every command runs
  across all accounts by default (`--account <handle>` narrows it).
- `xmarks capture` opens the bookmarks page headlessly, intercepts X's own
  internal GraphQL responses while auto-scrolling, and appends only **new**
  tweets (deduped by id) to that account's `store.json`. After the first full
  pull it stops as soon as it reaches bookmarks it already has, so scheduled
  runs take seconds (`--full` forces a complete rescan). Transient X rate
  limits are waited out instead of being mistaken for the end of the list.
- `xmarks analyze` clusters the not-yet-processed bookmarks, writes
  `digests/YYYY-MM-DD.md`, updates the dashboard, and marks them processed so
  they never show up again.
- All data lives under `XMARKS_HOME` (default `~/.xmarks`) — nothing private
  ever touches the repo.

## Quickstart

Requires Node.js ≥ 20 and [pnpm](https://pnpm.io) (npm works too).

```sh
git clone <this repo> && cd xmarks
pnpm install
pnpm exec playwright install chromium   # one-time browser download
pnpm build

node dist/cli.js login      # log in to X once, in the window that opens
node dist/cli.js capture    # pull your bookmarks
node dist/cli.js analyze    # organize them → digest + dashboard
node dist/cli.js dashboard --open
```

Optional: `npm link` (or `pnpm link --global`) puts `xmarks` on your PATH so you
can type `xmarks capture` instead of `node dist/cli.js capture`.

## Commands

All multi-bookmark commands accept `--account <handle>` and default to every
logged-in account.

| Command | What it does |
|---|---|
| `xmarks login [--account <handle>]` | Interactive X login; session filed under `accounts/<handle>/`. Run once per account. |
| `xmarks capture [--max N] [--since 7d] [--full] [--headful]` | Fetch bookmarks, add new ones to the store. Stops early at already-known bookmarks unless `--full`. Exits with a clear message if the session expired. |
| `xmarks analyze [--llm]` | Cluster + summarize unprocessed bookmarks → digest + dashboard, then mark them analyzed. |
| `xmarks dashboard [--open]` | Rebuild the searchable HTML dashboard from the full store. |
| `xmarks list [--new] [--limit N] [--all] [--json]` | Print bookmarks newest-first: date, author, engagement, topics, links. Defaults to 30 per account. |
| `xmarks stats` | Totals, backlog, top authors and domains. |
| `xmarks accounts` | List logged-in accounts and their store sizes. |
| `xmarks mark [ids…] [--all] [--topic T] [--undo]` | Set the analyzed flag — the hand-off for external analysis tools. |
| `xmarks enrich [ids…] [--max N]` | Fetch the content behind bookmarks (article bodies, threads, quoted tweets). Runs automatically for new bookmarks during capture (`--no-enrich` to skip). |
| `xmarks notes` | List the knowledge notes analysis agents have written. |
| `xmarks reset [--data] [--yes]` | Restore a clean state: delete everything, one account (`--account`), or data only (`--data` keeps logins). Confirms before deleting. |
| `xmarks home` | Print the active data directory and how it was resolved. |

### Capture bounds

- **Stop-on-known (default).** Bookmarks are served newest-bookmarked-first,
  so once the capture hits two pages' worth of ids it already has, everything
  deeper is guaranteed captured and it stops. Do one complete first pull
  (just let `xmarks capture` run to the end), then scheduled runs are fast.
- **`--since 7d | 24h | 2w | 2026-06-01`** keeps only tweets *created* after
  the cutoff. Caveat: X doesn't expose *when you bookmarked* a tweet, only
  when it was written — so `--since 7d` will skip an old tweet you bookmarked
  yesterday. Prefer stop-on-known for incremental runs; use `--since` when you
  genuinely only care about recent tweets.
- **`--max N`** captures at most N **new** bookmarks — already-captured ones
  are skipped without counting. So `xmarks capture --full --max 100` run
  repeatedly works through a large backlog exactly 100 fresh bookmarks at a
  time.

## Analyzing with your AI agent (recommended)

The best analysis layer is the AI agent you already use — Claude Code, Gemini
CLI, etc. No API key needed by xmarks itself. And it's built for **knowledge
absorption, not inventory**: capture auto-enriches every new bookmark with
the content behind it (full X Article bodies, self-threads, quoted tweets —
`xmarks enrich` backfills older ones), so the agent can actually *read* what
you saved, synthesize it, and persist the knowledge as notes
(`accounts/<handle>/notes/*.md`, listed by `xmarks notes`) that later
sessions load when you want to discuss or build on a topic.

The contract (full version in [`AGENTS.md`](AGENTS.md)):

1. Agent reads `xmarks list --new --json` (or a topic slice), including the
   enriched `content` and any external links worth following.
2. Agent synthesizes a knowledge brief — the ideas, not category counts —
   and writes/updates a note under `notes/`.
3. Agent records what it processed: `xmarks mark <ids…> --topic "<topic>"`,
   so the next session only sees genuinely new ones, and topics become
   filter chips in the dashboard.

### Installing the skill

The skill ships in the repo at `skills/xmarks/SKILL.md` (canonical) and
`.claude/skills/xmarks/SKILL.md` (so **Claude Code** auto-loads it when you
open a session in the repo — just say "analyze my new bookmarks"). To use it
from **any** directory or agent:

```sh
# From an xmarks checkout or npm install:
xmarks skill install            # installs for Claude Code + Antigravity
xmarks skill install --target claude        # just one agent

# Or with the standalone skills manager (no xmarks install needed):
npx skills add kyoicn/xmarks
```

`xmarks skill install` copies the skill to each agent's global skills dir —
`~/.claude/skills/xmarks` (Claude Code) and `~/.gemini/config/skills/xmarks`
(Antigravity / agy CLI + IDE). For any other agent, the same instructions are
in [`AGENTS.md`](AGENTS.md).

### Built-in analyze (fallback)

`xmarks analyze` works offline with heuristic grouping (link domain → hashtag →
author); `xmarks analyze --llm` uses the Claude API directly if you set
`ANTHROPIC_API_KEY` in `.env`, falling back to the heuristic on any failure.

## Scheduling the capture

`xmarks capture` is designed to run unattended. Samples for every platform are in
[`schedule/`](schedule/):

| Platform | File |
|---|---|
| macOS (launchd) | `schedule/com.user.xmarks.plist` |
| macOS / Linux (cron) | `schedule/crontab.sample` |
| Linux (systemd timer) | `schedule/xmarks.service` + `schedule/xmarks.timer` |
| Windows (Task Scheduler) | `schedule/windows-task.md` |

Each runs `node dist/cli.js capture` daily at 09:00 — edit the paths and time
to taste. If you also want a fully automatic morning digest, append
`&& node dist/cli.js analyze --llm` to the command.

## Re-authenticating

X sessions last weeks to months. When one expires, `xmarks capture` exits with
`No X session found. Run \`xmarks login\` first.` — run `xmarks login` again and
you're back.

## Data layout

```
~/.xmarks/               # XMARKS_HOME
└── accounts/
    └── <handle>/        # one folder per X account, named after its handle
        ├── profile/     # persistent browser profile (that account's session)
        ├── store.json   # all bookmarks, deduped by tweet id
        ├── digests/YYYY-MM-DD.md
        └── index.html   # the dashboard
```

The home directory resolves in this order: `XMARKS_HOME` environment variable →
`.env` in the current directory → `.env` in the xmarks repo → `~/.xmarks`.
The repo fallback means an `XMARKS_HOME` set in the repo's `.env` also applies to
scheduled jobs, which run without cd-ing into the repo. `xmarks home` shows what
resolved and why. To relocate your data permanently, set `XMARKS_HOME` in your
shell profile (or symlink `~/.xmarks` to the new location) and move the folder.

`store.json` schema per bookmark: `id`, `text`, `author`, `author_name`,
`created_at`, `url`, `links[]`, `media[]` (`{type, thumb, video_url?,
duration_ms?}` — for videos, `video_url` is the direct highest-bitrate mp4),
`article?` (`{title, preview}` for X long-form articles), `quoted_id?` /
`quoted_url?` (reference to a quoted tweet), `likes`, `retweets`,
`captured_at`, `analyzed`, `topics[]`.

Media **bytes** are not downloaded — only URLs and metadata. Note that X
Articles carry only title + preview here; the full body would require
visiting each article (a possible future `enrich` step, along with media
downloads).

## Privacy & caveats

- Your X credentials never leave your machine; they live only in the local
  browser profile. Nothing is sent anywhere except to X itself — and to
  Anthropic only if you opt into `--llm` (tweet text is sent for clustering).
- This automates X's internal web endpoints with your own session. That's fine
  for personal use of your own data, but it is technically against X's Terms
  of Service and can break when X ships web-app changes. The capture layer is
  deliberately schema-tolerant, but not immune.
- Keep the repo and `XMARKS_HOME` on a machine you trust — the browser profile
  is a logged-in session.

## Development

```sh
pnpm dev -- capture      # run the CLI from source (tsx)
pnpm typecheck
pnpm test                # parser + store unit tests
pnpm build
```

Future ideas: thread reconstruction, media download, full-text search index.
PRs welcome.

## License

MIT
