---
name: xmarks
description: Capture, browse, analyze, and organize the user's X (Twitter) bookmarks with the xmarks CLI. Use when the user asks to fetch/capture their bookmarks, analyze or summarize their bookmarks, or asks what they've been saving on X/Twitter.
---

# xmarks — X bookmarks capture & analysis

The repo root contains the `xmarks` CLI (run as `node dist/cli.js <command>` from
the repo, or `xmarks` if linked). Data lives outside the repo — `node dist/cli.js home`
prints where. Multiple X accounts are supported; commands run across all of
them unless `--account <handle>` is given.

## Commands you'll use

| Command | Purpose |
|---|---|
| `node dist/cli.js capture` | Fetch new bookmarks with the saved session (headless; stops at known bookmarks). |
| `node dist/cli.js list --new --json` | All not-yet-analyzed bookmarks as JSON, keyed by account handle. |
| `node dist/cli.js list --json` | Everything, same shape. |
| `node dist/cli.js mark <ids...> --topic "<topic>"` | Mark bookmarks analyzed and record their topic. |
| `node dist/cli.js mark --all` | Mark everything awaiting analysis as done. |
| `node dist/cli.js dashboard` | Rebuild the HTML dashboard (shows topics as filter chips). |
| `node dist/cli.js stats` / `accounts` | Counts and account overview. |

Bookmark JSON fields: `id`, `text`, `author`, `author_name`, `created_at`
(tweet date, ISO), `url`, `links[]`, `media[]` (`{type, thumb, video_url?,
duration_ms?}`), `article?` (`{title, preview}` for X long-form articles),
`quoted_id?`/`quoted_url?`, `likes`, `retweets`, `analyzed`, `topics[]`.

## Analysis workflow

When asked to analyze/summarize/organize bookmarks:

1. (Optional, if the user wants fresh data) run `capture` first.
2. Read `list --new --json`. If empty, say so and stop.
3. Cluster the bookmarks into coherent topics (aim for 3–12; judge by content,
   links, and article titles — not just authors). For each topic write a short
   summary of what was saved and why it might matter.
4. Deliver the digest to the user (in chat, or as a Markdown file if asked).
   Link each bookmark by its `url`. Note: `text` for articles/media-only
   tweets is often just a t.co link — use `article.title` and media info.
5. Record state: for each cluster run
   `node dist/cli.js mark <ids of that cluster> --topic "<topic name>"`.
   This removes them from `list --new` and makes topics filterable in the
   dashboard. Then run `dashboard` to refresh it.

Deep-dives ("what have I saved about X?", "summarize the linked articles")
work the same way but read `list --json` (everything) and skip step 5.
