# Agent guide — xmarks

This repo is `xmarks`, a CLI that captures the user's X (Twitter) bookmarks
into a local JSON store — including the content *behind* them (X Article
bodies, threads, quoted tweets). AI agents are the analysis layer, and the
goal is **knowledge absorption, not inventory**: read what the user saved,
synthesize it, persist it as notes, and use those notes as context in later
discussions. Never deliver "you have N bookmarks in category X" as the result.

## Working with the store

- Build once if needed: `pnpm install && pnpm build`; run `node dist/cli.js
  <cmd>` from the repo root. `home` prints the data location; don't edit
  `store.json` directly.
- `list --new --json` → not-yet-analyzed bookmarks (keyed by account handle);
  `list --json` → everything.
- Bookmark fields: `id`, `text`, `author`, `created_at`, `url`, `links[]`,
  `media[]`, `article?` (`{title, preview}`), `quoted_id?`, `topics[]`,
  `analyzed`, and `content?` (`{article_body?, thread?[], quoted_text?,
  enriched_at}`) once enriched.
- `capture` fetches new bookmarks and auto-enriches them. For bookmarks
  missing `content`, run `enrich <ids…>` (X-hosted content needs the saved
  session; external `links[]` you fetch yourself with your web tools).

## The workflow

1. **Scope** what to read: a topic (`topics[]` filter), the new delta, or a
   timeframe. Over ~25 bookmarks → pick the most valuable subset or ask.
   "Analyze everything" = iterate cluster by cluster (one real absorb + one
   note per topic, across multiple rounds — never one shallow pass); confirm
   the cluster plan first on large corpora.
2. **Gather**: read tweet text + `content.*`; follow important `links[]`;
   view information-carrying images if you are multimodal (photo URLs are
   public). Videos have no transcripts yet — note it when one is central.
3. **Synthesize** a knowledge brief: the ideas themselves (cross-source
   structure, agreements/conflicts, concrete "what to do with this", open
   questions), citing bookmark `url`s inline.
4. **Persist**: write/update `<account root>/notes/<topic-slug>.md`
   (frontmatter: `topic`, `updated`, `source_ids`). Merge into existing notes
   rather than duplicating. Notes are the long-term memory that later
   sessions (any agent) load before discussing a topic — write them to be
   read cold.
5. **Bookkeep** silently: `mark <ids…> --topic "<topic>"`, then `dashboard`.

For discussion requests ("brainstorm X", "how should I use Y"), read the
matching notes first and ground the conversation in them; absorb missing
material on demand.

Claude Code users get these instructions as a skill (`skills/xmarks/SKILL.md`);
`xmarks skill install` installs it globally for Claude Code and Antigravity.
