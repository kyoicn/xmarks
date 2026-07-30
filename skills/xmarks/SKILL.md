---
name: xmarks
description: Read, deeply understand, and discuss the user's X (Twitter) bookmarks with the xmarks CLI. Use when the user asks to capture bookmarks, read/analyze/absorb what they've saved, or wants to discuss/brainstorm topics from their bookmarks.
---

# xmarks — bookmark knowledge, not bookmark inventory

The user bookmarks things on X to **learn from them later**. Your job is to be
that "later": read the material, synthesize the knowledge, keep it loaded for
ongoing discussion. **Counting bookmarks per category is never the
deliverable.**

Run commands as `xmarks <cmd>`. `xmarks home` prints where data lives.
Multi-account: commands run across all accounts unless `--account <handle>`
is given.

## Data model

`list --json` / `list --new --json` → bookmarks keyed by account. Fields:
`id`, `text`, `author`, `created_at`, `url`, `links[]`, `media[]`
(`{type, thumb, video_url?, duration_ms?}`), `article?` (`{title, preview}`),
`quoted_id?`/`quoted_url?`, `analyzed`, `topics[]`, and — after enrichment —
`content?` (`{article_body?, thread?[], quoted_text?, enriched_at}`).

`capture` fetches new bookmarks AND auto-enriches them (fetches X Article
bodies, self-threads, quoted text — those sit behind the user's login, so only
the CLI can get them). If you meet bookmarks without `content`, run
`xmarks enrich <ids…>` (or bare `enrich` to backfill everything missing).

Knowledge notes live in `<account root>/notes/*.md` (`xmarks notes` lists
them; `xmarks home` + `accounts` give the root).

## What the user's words mean

The user speaks naturally — map intent, never ask them to name a mode:

- **"capture / fetch my bookmarks"** → run `capture`, report what's new.
- **"read / analyze / deep dive / absorb / what did I save about X"** →
  **Absorb** (below). This is the default for anything analysis-shaped.
- **"let's discuss / brainstorm / how do I use X (from my bookmarks)"** →
  read the matching note(s) in `notes/` first; if none exists, Absorb first,
  then engage in the discussion as the actual deliverable.
- **"tag / organize my bookmarks"** (or a huge untagged backlog blocks topic
  selection) → quick triage: cluster, `mark <ids…> --topic "<t>"`, done in
  one pass, no prose report needed beyond a line or two.

## Absorb — the core workflow

1. **Scope.** A topic ("loop engineering"), a timeframe, or the new-since-
   last-time delta. If the scope exceeds ~25 bookmarks, don't shallow-read
   everything — tell the user what's there in one sentence and either pick
   the most valuable subset (by engagement, depth of content, recency) or ask
   which slice to go deep on.

   **"Analyze everything / all my bookmarks"** is not a license to shallow-
   read: it means iterate. Cluster the corpus into topics (triage first if
   untagged), then run a real Absorb per cluster — one note each — working
   through clusters over multiple rounds (subagents may handle separate
   clusters in parallel). Report progress per cluster; if the corpus is
   large, confirm the cluster plan with the user before grinding through it.
   Skip clusters with no substance (bare links, misc) with a one-line note.
2. **Gather.** Ensure the scoped bookmarks have `content` (run `enrich` on
   the missing ones). Then actually read: tweet text, `content.article_body`,
   `content.thread`, `content.quoted_text`. Follow the `links[]` that matter
   with your web tools (GitHub READMEs, blog posts). For images that carry
   information (diagrams, config screenshots), download (`curl -o`) and view
   them — you are multimodal. Videos: no transcripts yet — read the
   surrounding text and say so when a video is central to the topic.
3. **Synthesize knowledge, not summaries.** The brief should teach:
   - The core ideas the sources collectively make, in your own structure —
     not one paragraph per bookmark.
   - Where sources disagree or complement each other.
   - What's actionable for THIS user (check `notes/` and conversation for
     their context), concretely.
   - Open questions worth exploring next.
   - Cite bookmarks inline by linking their `url`.
4. **Persist.** Write/update `notes/<topic-slug>.md` (create the dir if
   needed) with frontmatter (`topic`, `updated`, `source_ids`) and the
   synthesis. **Update** an existing note when absorbing new material on the
   same topic — merge, don't duplicate, and keep its open-questions list
   current. The note is what future sessions load, so write it to be read
   cold.

   **Newer material is always higher.** The reader re-reads a note after every
   update, so never make them scroll past what they've already read to find
   what's new:
   - Lead the note with a `## What's new` section. On each update **prepend** a
     dated bullet block (`### YYYY-MM-DD` newest at the very top) summarizing
     what this absorb added or changed, in 1–3 lines with inline source links.
     Keep the last few dates; fold older ones away once absorbed into the body.
   - Below it keep the durable `## Synthesis` — the read-cold knowledge. Where
     ordering is chronological or list-like (developments, releases, entries),
     put newer items above older ones there too.
   - Bump the frontmatter `updated` date on every change.
5. **Bookkeep.** `mark <ids…> --topic "<topic>"` for anything not yet
   analyzed, and rebuild `dashboard`. Silent hygiene — one line at most.

Deliver the brief in chat; mention the note path so the user knows it
persists.

## Discussion — the payoff

When the user wants to think WITH their bookmarks (apply an idea, brainstorm
a direction, "should I build this?"), the notes are your context: read the
relevant ones, ground your contributions in what they saved (cite the
sources), and bring your own knowledge to fill gaps — but distinguish "your
bookmarks say" from "I'd add". Append significant new conclusions from the
discussion to the note's open-questions/decisions section.
