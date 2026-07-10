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
  (2FA included). The session persists in a private browser profile on disk —
  no cookies to paste, no tokens to manage.
- `xbm capture` opens the bookmarks page headlessly, intercepts X's own
  internal GraphQL responses while auto-scrolling to the end, and appends only
  **new** tweets (deduped by id) to `store.json`.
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

| Command | What it does |
|---|---|
| `xbm login` | One-time interactive X login; session persists in the profile dir. |
| `xbm capture [--max N] [--headful]` | Fetch bookmarks, add new ones to the store. Exits with a clear message if the session expired. |
| `xbm analyze [--llm]` | Cluster + summarize unprocessed bookmarks → digest + dashboard, then mark them analyzed. |
| `xbm dashboard [--open]` | Rebuild the searchable HTML dashboard from the full store. |
| `xbm list [--new] [--json]` | Print bookmarks (optionally only unprocessed / as JSON). |
| `xbm stats` | Totals, backlog, top authors and domains. |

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
├── profile/             # persistent browser profile (your X session)
├── store.json           # all bookmarks, deduped by tweet id
├── digests/YYYY-MM-DD.md
└── index.html           # the dashboard
```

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

Future ideas: thread reconstruction, media download, full-text search index,
multi-account support. PRs welcome.

## License

MIT
