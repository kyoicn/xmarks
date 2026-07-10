# xmarks

Capture, organize, and summarize your X (Twitter) bookmarks — **no paid API required**.

`xbm` drives a browser with *your own* logged-in X session (the same free path
the X web app uses), stores every bookmark locally as JSON, and turns the new
ones into a dated Markdown digest plus a searchable HTML dashboard.

**Your daily workflow:** browse X and bookmark freely → a scheduled
`xbm capture` quietly collects new bookmarks in the background → whenever you
like, run `xbm analyze` (or ask your favorite AI assistant to read
`~/.xmarks/store.json`) to get everything clustered and summarized.

## How it works

- `xbm login` opens a real browser window once. You log in to X normally
  (2FA included). The tool detects which handle you signed in as and files the
  session under `accounts/<handle>/` — no cookies to paste, no tokens to
  manage. Log in again with a different account to add it; every command runs
  across all accounts by default (`--account <handle>` narrows it).
- `xbm capture` opens the bookmarks page headlessly, intercepts X's own
  internal GraphQL responses while auto-scrolling, and appends only **new**
  tweets (deduped by id) to that account's `store.json`. After the first full
  pull it stops as soon as it reaches bookmarks it already has, so scheduled
  runs take seconds (`--full` forces a complete rescan). Transient X rate
  limits are waited out instead of being mistaken for the end of the list.
- `xbm analyze` clusters the not-yet-processed bookmarks, writes
  `digests/YYYY-MM-DD.md`, updates the dashboard, and marks them processed so
  they never show up again.
- All data lives under `XBM_HOME` (default `~/.xmarks`) — nothing private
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

Optional: `npm link` (or `pnpm link --global`) puts `xbm` on your PATH so you
can type `xbm capture` instead of `node dist/cli.js capture`.

## Commands

All multi-bookmark commands accept `--account <handle>` and default to every
logged-in account.

| Command | What it does |
|---|---|
| `xbm login [--account <handle>]` | Interactive X login; session filed under `accounts/<handle>/`. Run once per account. |
| `xbm capture [--max N] [--since 7d] [--full] [--headful]` | Fetch bookmarks, add new ones to the store. Stops early at already-known bookmarks unless `--full`. Exits with a clear message if the session expired. |
| `xbm analyze [--llm]` | Cluster + summarize unprocessed bookmarks → digest + dashboard, then mark them analyzed. |
| `xbm dashboard [--open]` | Rebuild the searchable HTML dashboard from the full store. |
| `xbm list [--new] [--limit N] [--all] [--json]` | Print bookmarks newest-first: date, author, engagement, topics, links. Defaults to 30 per account. |
| `xbm stats` | Totals, backlog, top authors and domains. |
| `xbm accounts` | List logged-in accounts and their store sizes. |
| `xbm reset [--data] [--yes]` | Restore a clean state: delete everything, one account (`--account`), or data only (`--data` keeps logins). Confirms before deleting. |
| `xbm home` | Print the active data directory and how it was resolved. |

### Capture bounds

- **Stop-on-known (default).** Bookmarks are served newest-bookmarked-first,
  so once the capture hits two pages' worth of ids it already has, everything
  deeper is guaranteed captured and it stops. Do one complete first pull
  (just let `xbm capture` run to the end), then scheduled runs are fast.
- **`--since 7d | 24h | 2w | 2026-06-01`** keeps only tweets *created* after
  the cutoff. Caveat: X doesn't expose *when you bookmarked* a tweet, only
  when it was written — so `--since 7d` will skip an old tweet you bookmarked
  yesterday. Prefer stop-on-known for incremental runs; use `--since` when you
  genuinely only care about recent tweets.
- **`--max N`** captures at most N **new** bookmarks — already-captured ones
  are skipped without counting. So `xbm capture --full --max 100` run
  repeatedly works through a large backlog exactly 100 fresh bookmarks at a
  time.

## AI-powered analysis (optional)

By default `xbm analyze` groups bookmarks heuristically (link domain →
hashtag → author) — free, offline, but crude.

With a Claude API key it gets real topic clustering and per-topic summaries:

```sh
cp .env.example .env        # then set ANTHROPIC_API_KEY
xbm analyze --llm
```

If the API call fails for any reason, it falls back to the heuristic grouping
— your digest is never blocked on the API.

**Using Claude Code / another AI assistant instead?** Just point it at
`~/.xmarks/store.json` — every bookmark is there with text, author, links,
media, and an `analyzed` flag.

## Scheduling the capture

`xbm capture` is designed to run unattended. Samples for every platform are in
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

X sessions last weeks to months. When one expires, `xbm capture` exits with
`No X session found. Run \`xbm login\` first.` — run `xbm login` again and
you're back.

## Data layout

```
~/.xmarks/               # XBM_HOME
└── accounts/
    └── <handle>/        # one folder per X account, named after its handle
        ├── profile/     # persistent browser profile (that account's session)
        ├── store.json   # all bookmarks, deduped by tweet id
        ├── digests/YYYY-MM-DD.md
        └── index.html   # the dashboard
```

The home directory resolves in this order: `XBM_HOME` environment variable →
`.env` in the current directory → `.env` in the xmarks repo → `~/.xmarks`.
The repo fallback means an `XBM_HOME` set in the repo's `.env` also applies to
scheduled jobs, which run without cd-ing into the repo. `xbm home` shows what
resolved and why. To relocate your data permanently, set `XBM_HOME` in your
shell profile (or symlink `~/.xmarks` to the new location) and move the folder.

`store.json` schema per bookmark: `id`, `text`, `author`, `author_name`,
`created_at`, `url`, `links[]`, `media[]`, `likes`, `retweets`,
`captured_at`, `analyzed`, `topics[]`.

## Privacy & caveats

- Your X credentials never leave your machine; they live only in the local
  browser profile. Nothing is sent anywhere except to X itself — and to
  Anthropic only if you opt into `--llm` (tweet text is sent for clustering).
- This automates X's internal web endpoints with your own session. That's fine
  for personal use of your own data, but it is technically against X's Terms
  of Service and can break when X ships web-app changes. The capture layer is
  deliberately schema-tolerant, but not immune.
- Keep the repo and `XBM_HOME` on a machine you trust — the browser profile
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
