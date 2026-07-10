# xmarks — Build Plan

A portable CLI that captures your X (Twitter) bookmarks via your own logged-in
browser session (no paid API), stores them locally, and organizes/summarizes new
ones on demand. Designed to be cloned and used by anyone, cross-platform.

## Goal / user workflow

Browse X, bookmark freely. A scheduled `capture` runs in the background and
appends only new bookmarks to a local store. Whenever the user asks
"analyze and organize my new bookmarks", the unprocessed ones are clustered,
summarized, added to a digest + dashboard, and marked processed so they never
repeat.

## Design decisions (locked)

- **Language:** TypeScript (Node ≥ 20; dev machine has v24, pnpm).
- **Auth/capture engine:** Playwright **persistent browser profile**. User runs
  `xmarks login` once (real browser window, normal X login, incl. 2FA). Session
  persists in the profile dir — no cookies/tokens to manage, self-heals when X
  changes its web app.
- **Why not alternatives:** session-token = fragile + DevTools digging;
  userscript = not hands-off. Rejected for portability.
- **Capture method:** load `x.com/i/bookmarks`, intercept the internal GraphQL
  `Bookmarks` response bodies via `page.on('response')` (query-id agnostic —
  we read whatever the page calls), auto-scroll until no new IDs appear.
- **Storage:** single JSON store, deduped by tweet id, incremental.
- **Home dir (portable, cwd-independent):** `XMARKS_HOME` (default `~/.x-bookmarks`)
  holds `profile/` (browser session) and `store.json`. The repo itself stays
  clean — no user data committed.
- **Analysis:** two modes. (a) **heuristic** default (no API key) groups by
  author/hashtag/domain; (b) **`--llm`** uses `ANTHROPIC_API_KEY` +
  `@anthropic-ai/sdk` (model `claude-fable-5`) for topic clustering + summaries.
  Claude Code users can also just point Claude at `store.json` directly.
- **Output:** self-contained searchable **HTML dashboard** + dated **Markdown
  digest** per run.
- **Scheduling:** ship a plain CLI + docs & sample files for cron, launchd,
  systemd, and Windows Task Scheduler (no OS lock-in).
- **License:** MIT. **Repo:** private-or-public is the user's call at push time;
  build initializes git + first commit locally, does NOT push.

## Repo layout

```
xmarks/
├── README.md               # quickstart, how it works, re-auth, scheduling
├── LICENSE                 # MIT
├── PLAN.md                 # this file
├── package.json            # bin: xmarks -> dist/cli.js ; scripts: build/dev/typecheck/test
├── tsconfig.json
├── tsup.config.ts          # bundle src -> dist, shebang on cli
├── .gitignore              # node_modules, dist, .env, data/, *.local
├── .env.example            # ANTHROPIC_API_KEY=, XMARKS_HOME=
├── src/
│   ├── cli.ts              # commander entry: login|capture|analyze|dashboard|list|stats
│   ├── config.ts           # resolve XMARKS_HOME, paths, load .env, defaults
│   ├── store.ts            # load/save/upsert store.json, dedupe, mark-analyzed
│   ├── types.ts            # Bookmark, Store, Cluster types
│   ├── capture/
│   │   ├── browser.ts      # launchPersistentContext(profile dir)
│   │   ├── capture.ts      # navigate, intercept GraphQL, auto-scroll loop
│   │   └── parse.ts        # walk GraphQL JSON -> Bookmark[] (tolerant extractor)
│   ├── analyze/
│   │   ├── heuristic.ts    # group by author/hashtag/domain, no API
│   │   └── llm.ts          # Claude API clustering + per-cluster summary
│   ├── output/
│   │   ├── dashboard.ts    # render store -> single self-contained index.html
│   │   └── digest.ts       # render new items -> digests/YYYY-MM-DD.md
│   └── util/log.ts         # tiny logger
├── test/
│   └── parse.test.ts       # parser unit test against a saved GraphQL fixture
├── fixtures/
│   └── bookmarks.sample.json
└── schedule/
    ├── com.user.xbookmarks.plist   # launchd sample (macOS)
    ├── crontab.sample              # cron line (macOS/Linux)
    ├── xbookmarks.service          # systemd unit + .timer (Linux)
    └── windows-task.md             # Task Scheduler steps
```

## Data schema (`store.json`)

```jsonc
{
  "version": 1,
  "updated_at": "ISO",
  "bookmarks": {
    "<tweet_id>": {
      "id": "string",
      "text": "string",
      "author": "@handle",
      "author_name": "string",
      "created_at": "ISO",
      "url": "https://x.com/handle/status/id",
      "links": ["expanded_url", ...],
      "media": ["media_url", ...],
      "likes": 0,
      "retweets": 0,
      "captured_at": "ISO",
      "analyzed": false,
      "topics": []          // filled by analyze
    }
  }
}
```

## CLI surface

| Command | Behavior |
|---|---|
| `xmarks login` | Opens headed browser to `x.com/i/bookmarks`; waits until logged in; persists profile. |
| `xmarks capture [--max N] [--headful]` | Headless by default; intercepts Bookmarks GraphQL, scrolls to end, upserts new items. Detects login-expiry and exits with "run xmarks login". Prints "N new". |
| `xmarks analyze [--llm]` | Processes `analyzed:false` items → clusters + summaries → writes digest, rebuilds dashboard, marks analyzed. Heuristic unless `--llm`. |
| `xmarks dashboard [--open]` | (Re)builds `index.html` from full store; `--open` launches it. |
| `xmarks list [--new] [--json]` | Prints bookmarks (optionally only unprocessed). |
| `xmarks stats` | Counts: total, new, top authors/domains. |

## Capture algorithm (capture.ts)

1. `launchPersistentContext(XMARKS_HOME/profile)`, headless default.
2. `page.on('response')`: if URL includes `/Bookmarks`, `await res.json()`, push to buffer.
3. Navigate to bookmarks; if redirected to `/login` → throw `NotLoggedIn`.
4. Loop: scroll to bottom, wait ~2.5s, collect ids; stop after 5 consecutive
   no-growth rounds or `--max` reached (polite cap).
5. `parse()` buffer → `Bookmark[]`; `store.upsert()` (dedupe by id, keep earliest
   captured_at, refresh counts). Save.
6. Report new count.

## Parser (parse.ts)

Recursive walk over GraphQL JSON; for any node with `legacy.full_text`, emit a
Bookmark (id from `rest_id`/`id_str`, author from `core.user_results.result.legacy`,
links from `entities.urls`, media from `extended_entities.media`). Tolerant of
`TweetWithVisibilityResults` / nested `tweet` wrappers. Unit-tested against
`fixtures/bookmarks.sample.json`.

## Analysis

- **heuristic.ts:** bucket by (a) shared domain in links, (b) hashtags, (c) author;
  produce clusters with counts; no external calls.
- **llm.ts:** batch new bookmarks to Claude (`claude-fable-5`), request JSON of
  `{clusters:[{topic, tweet_ids, summary}]}`; assign `topics[]` back to records.
  Falls back to heuristic if no `ANTHROPIC_API_KEY`.
- Both feed the same `digest.ts` + `dashboard.ts` renderers.

## Dashboard (dashboard.ts)

Single self-contained `index.html` (inline CSS/JS, no external requests):
client-side search box, filter chips by topic/author, cards with text, author
link, media thumbs, outbound links, date. Light/dark aware. Written to
`XMARKS_HOME/index.html`.

## Scheduling docs (README + schedule/)

Sample daily 9am invocations of `xmarks capture` for launchd, cron, systemd timer,
Windows Task Scheduler. Note: capture only; analysis stays on-demand (user asks
Claude) — with an optional note on chaining `xmarks analyze --llm` for a fully
automated morning digest.

## Dependencies

`playwright`, `commander`, `dotenv`, `@anthropic-ai/sdk` (optional at runtime),
`zod` (config/validation). Dev: `typescript`, `tsup`, `tsx`, `vitest`,
`@types/node`. Post-install note: `pnpm exec playwright install chromium`.

## Build steps (the `goal` run executes these in order)

1. `mkdir` tree; write all files above.
2. `pnpm init` + install deps; `pnpm exec playwright install chromium`.
3. Implement config → types → store → parse (+ fixture + test) → capture/browser
   → capture → heuristic → llm → digest → dashboard → cli.
4. `pnpm run typecheck` and `pnpm test` green.
5. Smoke: `xmarks --help`, `xmarks capture` against fixture-mode / dry parse, `xmarks
   dashboard` renders from a seeded store.
6. Write README (quickstart, how-it-works, re-auth, scheduling, privacy note),
   LICENSE (MIT), `.env.example`.
7. `git init`, add, first commit: `feat: initial x-bookmarks capture+organize CLI`.
8. Print next steps: `xmarks login`, then run + schedule; offer `gh repo create`
   (public/private) — NOT executed until user says so.

## Acceptance criteria

- [ ] `pnpm install && pnpm build && pnpm typecheck && pnpm test` all pass.
- [ ] `xmarks --help` lists all commands.
- [ ] Parser test passes against the saved fixture.
- [ ] `xmarks dashboard` produces a working self-contained HTML from a seeded store.
- [ ] `xmarks capture` runs, and on a machine without a session prints a clear
      "run xmarks login" message instead of crashing.
- [ ] Re-running capture adds only new ids (dedupe verified).
- [ ] README documents setup + scheduling on macOS/Linux/Windows.
- [ ] Repo has MIT LICENSE, .gitignore excludes user data, one clean commit.
- [ ] No secrets or user data committed; store/profile live under `XMARKS_HOME`.

## Out of scope (v1)

- Pushing to GitHub (done later, on user's word).
- Multi-account, threads reconstruction, media download, full-text DB/search
  backend. Note as future work in README.

## Known limitations / honesty

- Automates X's internal web endpoints with the user's own session: fine for
  personal use, technically against X ToS, may break on X web-app changes
  (capture is resilient by design but not immune).
- Full live capture can't be verified in the build turn without the user's login;
  parser is verified via fixture, capture via a clear no-session path.
