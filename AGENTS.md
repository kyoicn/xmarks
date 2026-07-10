# Agent guide — xmarks

This repo is `xmarks`, a CLI that captures the user's X (Twitter) bookmarks into
a local JSON store and organizes them. AI agents (Claude Code, Gemini CLI,
etc.) are the intended analysis layer: read the store, cluster and summarize,
then record what you processed.

## Working with the store

- Build once if needed: `pnpm install && pnpm build`. Run commands as
  `node dist/cli.js <command>` from the repo root.
- Data lives outside the repo (per X account). `node dist/cli.js home` prints
  the location. Don't edit `store.json` directly — use the CLI.
- `node dist/cli.js list --new --json` → not-yet-analyzed bookmarks as JSON,
  keyed by account handle. `--json` without `--new` returns everything.
- Bookmark fields: `id`, `text`, `author`, `author_name`, `created_at`, `url`,
  `links[]`, `media[]` (`{type, thumb, video_url?, duration_ms?}`),
  `article?` (`{title, preview}`), `quoted_id?`, `quoted_url?`, `likes`,
  `retweets`, `analyzed`, `topics[]`.

## Analysis contract

1. Optionally `node dist/cli.js capture` for fresh data (needs a logged-in
   session; it will say so if there isn't one).
2. Read `list --new --json`; cluster into 3–12 topics; summarize each.
   Articles and media-only tweets have empty-ish `text` — use `article.title`
   and media metadata instead.
3. Deliver the digest to the user.
4. Record state per cluster:
   `node dist/cli.js mark <ids…> --topic "<topic>"` — then
   `node dist/cli.js dashboard` to refresh the HTML view.
   (`mark --all` if you didn't assign topics; `mark --undo` reverts.)

Claude Code users: the same instructions live as a project skill in
`.claude/skills/xmarks/SKILL.md`.
