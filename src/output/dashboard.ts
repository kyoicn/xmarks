import fs from 'node:fs';
import path from 'node:path';
import { getAll, getNew } from '../store';
import type { AccountPaths } from '../config';
import type { Store } from '../types';

interface Note {
  slug: string;
  topic: string;
  updated: string;
  source_ids: string[];
  markdown: string;
  /** Bookmarks tagged with this topic that weren't sources of the note. */
  stale_extra: number;
  /** Tweet date of the most recent bookmark on this topic. */
  latest_bookmark: string;
}

/** Lenient loader for agent-written notes (markdown + optional frontmatter). */
export function loadNotes(notesDir: string): Omit<Note, 'stale_extra' | 'latest_bookmark'>[] {
  if (!fs.existsSync(notesDir)) return [];
  return fs
    .readdirSync(notesDir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => {
      const full = path.join(notesDir, f);
      const raw = fs.readFileSync(full, 'utf8');
      const slug = f.replace(/\.md$/, '');
      let topic = slug;
      let updated = fs.statSync(full).mtime.toISOString().slice(0, 10);
      let source_ids: string[] = [];
      let markdown = raw;

      const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
      if (fm) {
        markdown = raw.slice(fm[0].length);
        const lines = fm[1].split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
          const kv = lines[i].match(/^(\w+):\s*(.*)$/);
          if (!kv) continue;
          const [, key, value] = kv;
          if (key === 'topic' && value) topic = value.replace(/^["']|["']$/g, '');
          if (key === 'updated' && value) updated = value.slice(0, 10);
          if (key === 'source_ids') {
            if (value.startsWith('[')) {
              source_ids = value
                .replace(/^\[|\]$/g, '')
                .split(',')
                .map((s) => s.trim().replace(/^["']|["']$/g, ''))
                .filter(Boolean);
            } else {
              while (i + 1 < lines.length && /^\s+-\s+/.test(lines[i + 1])) {
                i++;
                source_ids.push(lines[i].replace(/^\s+-\s+/, '').trim().replace(/^["']|["']$/g, ''));
              }
            }
          }
        }
      }
      return { slug, topic, updated, source_ids, markdown };
    });
}

/** Render the store + notes into a self-contained knowledge dashboard. */
export function renderDashboard(store: Store, account: AccountPaths): string {
  const bookmarks = getAll(store);
  const notes: Note[] = loadNotes(account.notes).map((n) => {
    const related = bookmarks.filter(
      (b) => b.topics.includes(n.topic) || n.source_ids.includes(b.id),
    );
    const dates = related.map((b) => b.created_at || b.captured_at).filter(Boolean).sort();
    return {
      ...n,
      stale_extra: related.filter((b) => !n.source_ids.includes(b.id)).length,
      latest_bookmark: dates.length > 0 ? dates[dates.length - 1].slice(0, 10) : '',
    };
  });
  // Most-recently-updated notes first, so freshly-absorbed topics rise to the top.
  notes.sort((a, b) => (b.updated + b.latest_bookmark).localeCompare(a.updated + a.latest_bookmark));

  const captured = bookmarks.map((b) => b.captured_at).filter(Boolean).sort();
  const meta = {
    handle: account.handle,
    total: bookmarks.length,
    topics: new Set(bookmarks.flatMap((b) => b.topics)).size,
    notes: notes.length,
    awaiting: getNew(store).length,
    last_capture: captured.length > 0 ? captured[captured.length - 1].slice(0, 16).replace('T', ' ') : '—',
    generated: new Date().toISOString().slice(0, 16).replace('T', ' '),
  };

  const payload = JSON.stringify({ bookmarks, notes, meta }).replace(/</g, '\\u003c');
  return TEMPLATE.replace('__DATA__', payload).replaceAll('__TITLE__', `xmarks · @${account.handle}`);
}

export function writeDashboard(store: Store, account: AccountPaths): string {
  fs.mkdirSync(path.dirname(account.dashboard), { recursive: true });
  fs.writeFileSync(account.dashboard, renderDashboard(store, account));
  return account.dashboard;
}

const TEMPLATE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>__TITLE__</title>
<style>
  :root {
    --bg: #f7f7f8; --card: #ffffff; --text: #17181c; --muted: #6b7280;
    --accent: #2563eb; --chip: #e5e7eb; --chip-on: #2563eb; --border: #e5e7eb;
    --warn-bg: #fef3c7; --warn-text: #92400e;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #101114; --card: #1a1c20; --text: #e7e8ea; --muted: #9ca3af;
      --accent: #60a5fa; --chip: #2a2d33; --chip-on: #1d4ed8; --border: #2a2d33;
      --warn-bg: #3a2e10; --warn-text: #fbbf24;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.55 -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { padding: 20px 24px 0; max-width: 980px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: var(--muted); font-size: 13px; }
  .meta b { color: var(--text); font-weight: 600; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 0; align-items: center; }
  input[type=search], select {
    background: var(--card); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 8px 12px; font-size: 14px;
  }
  input[type=search] { flex: 1; min-width: 220px; }
  .tabs { display: flex; gap: 4px; margin: 16px 0 0; border-bottom: 1px solid var(--border); }
  .tabs button { background: none; border: none; color: var(--muted); font-size: 14.5px;
    padding: 8px 14px 10px; cursor: pointer; border-bottom: 2px solid transparent; }
  .tabs button.on { color: var(--text); font-weight: 600; border-bottom-color: var(--accent); }
  main { max-width: 980px; margin: 0 auto; padding: 18px 24px 48px; }
  .hidden { display: none !important; }

  /* Knowledge */
  #knowledge { display: grid; grid-template-columns: 250px minmax(0, 1fr); gap: 18px; align-items: start; }
  #note-nav { position: sticky; top: 12px; display: flex; flex-direction: column; gap: 6px; }
  .nav-item { background: var(--card); border: 1px solid var(--border); border-radius: 10px;
    padding: 10px 12px; cursor: pointer; text-align: left; color: var(--text); font: inherit; }
  .nav-item:hover { border-color: var(--accent); }
  .nav-item.on { border-color: var(--accent); box-shadow: inset 3px 0 0 var(--accent); }
  .nav-item .nt { font-weight: 600; font-size: 14px; }
  .nav-item .nm { color: var(--muted); font-size: 12px; margin-top: 2px; }
  .nav-item .nb { display: inline-block; background: var(--warn-bg); color: var(--warn-text);
    font-size: 11px; border-radius: 999px; padding: 1px 8px; margin-top: 4px; }
  #note-view { min-width: 0; }
  .toc { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 2px; }
  .toc a { background: var(--chip); color: var(--text); text-decoration: none;
    font-size: 12px; border-radius: 999px; padding: 3px 10px; }
  .toc a:hover { background: var(--chip-on); color: #fff; }
  @media (max-width: 720px) {
    #knowledge { grid-template-columns: 1fr; }
    #note-nav { position: static; flex-direction: row; overflow-x: auto; padding-bottom: 4px; }
    .nav-item { flex: 0 0 auto; max-width: 230px; }
  }
  .note { background: var(--card); border: 1px solid var(--border); border-radius: 12px;
    padding: 20px 24px; margin-bottom: 18px; }
  .note-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .note-head h2 { font-size: 17px; margin: 0; }
  .note-head .when { color: var(--muted); font-size: 12.5px; }
  .badge { background: var(--warn-bg); color: var(--warn-text); font-size: 12px;
    border-radius: 999px; padding: 2px 10px; }
  .note-body h1, .note-body h2, .note-body h3 { font-size: 15.5px; margin: 14px 0 6px; }
  .note-body p { margin: 8px 0; }
  .note-body ul, .note-body ol { margin: 6px 0; padding-left: 22px; }
  .note-body li { margin: 3px 0; }
  .note-body blockquote { border-left: 3px solid var(--border); margin: 8px 0; padding: 2px 12px; color: var(--muted); }
  .note-body code { background: var(--chip); border-radius: 4px; padding: 1px 5px; font-size: 13px; }
  .note-body pre { background: var(--chip); border-radius: 8px; padding: 10px 12px; overflow-x: auto; }
  .note-body pre code { background: none; padding: 0; }
  .note-body a { color: var(--accent); }
  .sources summary { cursor: pointer; color: var(--muted); font-size: 13px; margin-top: 10px; }
  .srcrow { font-size: 13px; padding: 5px 0; border-top: 1px solid var(--border); }
  .srcrow a { color: var(--accent); text-decoration: none; font-weight: 600; }
  .srcrow .when { color: var(--muted); margin-right: 6px; }
  #empty-knowledge { color: var(--muted); padding: 40px 10px; text-align: center; }
  #empty-knowledge code { background: var(--chip); border-radius: 4px; padding: 1px 6px; }

  /* Library */
  #chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 0 12px; }
  .chip { background: var(--chip); border: none; border-radius: 999px; padding: 4px 12px;
    font-size: 12.5px; cursor: pointer; color: var(--text); }
  .chip.on { background: var(--chip-on); color: #fff; }
  #grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 14px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px;
    padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; overflow-wrap: anywhere; }
  .who { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
  .who a { color: var(--accent); text-decoration: none; font-weight: 600; }
  .when { color: var(--muted); white-space: nowrap; }
  .text { white-space: pre-wrap; }
  .article-title { font-weight: 600; }
  .article-title::before { content: "📄 "; }
  .qt { border-left: 3px solid var(--border); padding: 2px 10px; color: var(--muted); font-size: 13.5px; }
  .links a { display: block; color: var(--accent); font-size: 13px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; }
  .media { display: flex; gap: 6px; overflow-x: auto; }
  .media img { height: 90px; border-radius: 8px; }
  .media a.vid { position: relative; display: inline-block; }
  .media a.vid span { position: absolute; left: 6px; bottom: 6px; background: rgba(0,0,0,.7);
    color: #fff; font-size: 11px; padding: 2px 7px; border-radius: 999px; }
  details.deep summary { cursor: pointer; color: var(--accent); font-size: 13.5px; }
  details.deep .long { max-height: 420px; overflow-y: auto; font-size: 14px;
    border-top: 1px solid var(--border); margin-top: 8px; padding-top: 8px; }
  details.deep ol.thread { padding-left: 20px; }
  details.deep ol.thread li { margin: 8px 0; white-space: pre-wrap; }
  .foot { display: flex; justify-content: space-between; align-items: center;
    color: var(--muted); font-size: 12.5px; margin-top: auto; }
  .topics span { background: var(--chip); border-radius: 999px; padding: 2px 9px; margin-right: 4px; }
  #empty-library { color: var(--muted); padding: 40px 10px; text-align: center; grid-column: 1 / -1; }
</style>
</head>
<body>
<header>
  <h1>__TITLE__</h1>
  <div class="meta" id="strip"></div>
  <div class="controls">
    <input id="q" type="search" placeholder="Search everything — tweets, articles, threads, notes…">
    <select id="author" class="lib-only"><option value="">All authors</option></select>
    <select id="sort" class="lib-only">
      <option value="date">Newest first</option>
      <option value="likes">Most liked</option>
    </select>
  </div>
  <div class="tabs">
    <button id="tab-knowledge">Knowledge</button>
    <button id="tab-library">Library</button>
  </div>
</header>
<main>
  <section id="knowledge">
    <nav id="note-nav"></nav>
    <div id="note-view"></div>
  </section>
  <section id="library">
    <div id="chips"></div>
    <div id="grid"></div>
  </section>
</main>
<script id="data" type="application/json">__DATA__</script>
<script>
var DATA = JSON.parse(document.getElementById('data').textContent);
var byId = {};
DATA.bookmarks.forEach(function (b) { byId[b.id] = b; });
var state = { q: '', author: '', topic: '', sort: 'date', tab: 'knowledge', note: '' };
if (DATA.notes.length === 0) state.tab = 'library';
var h = decodeURIComponent(location.hash.slice(1));
if (h === 'library') state.tab = 'library';
else if (h.indexOf('knowledge') === 0) {
  state.tab = 'knowledge';
  if (h.indexOf('knowledge/') === 0) state.note = h.slice('knowledge/'.length);
}
var $ = function (id) { return document.getElementById(id); };

function esc(s) {
  return String(s).replace(/[&<>"']/g, function (ch) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
  });
}
function fmtDate(iso) { return iso ? iso.slice(0, 10) : ''; }
function fmtDur(ms) {
  var t = Math.round(ms / 1000);
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

/* ---- tiny markdown renderer (input is escaped first) ---- */
function inlineMd(s) {
  return s
    .replace(/\\x60([^\\x60]+)\\x60/g, function (m, c) { return '<code>' + c + '</code>'; })
    .replace(/\\*\\*([^*]+)\\*\\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\\*([^*]+)\\*/g, '$1<em>$2</em>')
    .replace(/\\[([^\\]]+)\\]\\((https?:[^)\\s]+)\\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}
function md(src) {
  var lines = esc(src).split('\\n');
  var out = '', list = null, code = false, para = [];
  function flushP() { if (para.length) { out += '<p>' + inlineMd(para.join(' ')) + '</p>'; para = []; } }
  function flushL() { if (list) { out += '</' + list + '>'; list = null; } }
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (line.indexOf(String.fromCharCode(96, 96, 96)) === 0) {
      flushP(); flushL(); code = !code; out += code ? '<pre><code>' : '</code></pre>'; continue;
    }
    if (code) { out += line + '\\n'; continue; }
    var h = line.match(/^(#{1,6}) (.*)$/);
    if (h) { flushP(); flushL(); var n = h[1].length; out += '<h' + n + '>' + inlineMd(h[2]) + '</h' + n + '>'; continue; }
    if (/^\\s*(-{3,}|\\*{3,})\\s*$/.test(line)) { flushP(); flushL(); out += '<hr>'; continue; }
    var ul = line.match(/^\\s*[-*] (.*)$/), ol = line.match(/^\\s*\\d+[.)] (.*)$/);
    if (ul || ol) {
      flushP();
      var want = ul ? 'ul' : 'ol';
      if (list !== want) { flushL(); out += '<' + want + '>'; list = want; }
      out += '<li>' + inlineMd((ul || ol)[1]) + '</li>'; continue;
    }
    var bq = line.match(/^\\s*> ?(.*)$/);
    if (bq) { flushP(); flushL(); out += '<blockquote>' + inlineMd(bq[1]) + '</blockquote>'; continue; }
    if (line.trim() === '') { flushP(); flushL(); continue; }
    para.push(line.trim());
  }
  flushP(); flushL();
  return out;
}
/* markdown uses backticks — recover them from placeholder after escaping */
function mdSafe(src) { return md(src.split(String.fromCharCode(96)).join('\\x60')); }

/* ---- status strip ---- */
(function () {
  var m = DATA.meta;
  $('strip').innerHTML =
    '<b>' + m.total + '</b> bookmarks · <b>' + m.topics + '</b> topics · <b>' + m.notes + '</b> notes' +
    (m.awaiting > 0 ? ' · <b>' + m.awaiting + '</b> awaiting absorb' : '') +
    ' · last capture ' + esc(m.last_capture) + ' UTC';
})();

/* ---- knowledge tab ---- */
function srcRow(b) {
  var t = b.text.replace(/\\s+/g, ' ').slice(0, 90);
  if (b.article) t = '📄 ' + b.article.title;
  return '<div class="srcrow"><span class="when">' + fmtDate(b.created_at) + '</span>' +
    '<a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + esc(b.author || '@?') + '</a> ' +
    esc(t) + '</div>';
}
function noteBySlug(slug) {
  for (var i = 0; i < DATA.notes.length; i++) if (DATA.notes[i].slug === slug) return DATA.notes[i];
  return null;
}
function renderKnowledge() {
  var nav = $('note-nav'), view = $('note-view');
  if (DATA.notes.length === 0) {
    nav.innerHTML = '';
    view.innerHTML = '<div id="empty-knowledge">No knowledge notes yet.<br><br>' +
      'Ask your agent to <code>read my bookmarks about &lt;topic&gt;</code> — the synthesis lands here.</div>';
    return;
  }
  var q = state.q.toLowerCase();
  var filtered = DATA.notes.filter(function (n) {
    return !q || (n.topic + ' ' + n.markdown).toLowerCase().indexOf(q) !== -1;
  });
  if (filtered.length === 0) {
    nav.innerHTML = '';
    view.innerHTML = '<div id="empty-knowledge">No notes match your search.</div>';
    return;
  }
  if (!filtered.some(function (n) { return n.slug === state.note; })) state.note = filtered[0].slug;

  nav.innerHTML = filtered.map(function (n) {
    var sources = n.source_ids.filter(function (id) { return byId[id]; }).length;
    return '<button class="nav-item' + (n.slug === state.note ? ' on' : '') + '" data-slug="' + esc(n.slug) + '">' +
      '<div class="nt">' + esc(n.topic) + '</div>' +
      '<div class="nm">note ' + esc(n.updated) + ' · ' + sources + ' source' + (sources === 1 ? '' : 's') + '</div>' +
      (n.latest_bookmark ? '<div class="nm">latest bookmark ' + esc(n.latest_bookmark) + '</div>' : '') +
      (n.stale_extra > 0 ? '<span class="nb">⚠ ' + n.stale_extra + ' new</span>' : '') +
      '</button>';
  }).join('');

  var n = noteBySlug(state.note);
  var sources = n.source_ids.map(function (id) { return byId[id]; }).filter(Boolean)
    .sort(function (a, b) { return (b.created_at || b.captured_at || '').localeCompare(a.created_at || a.captured_at || ''); });
  view.innerHTML = '<article class="note">' +
    '<div class="note-head"><h2>' + esc(n.topic) + '</h2>' +
    '<span class="when">note updated ' + esc(n.updated) +
    (n.latest_bookmark ? ' · latest bookmark ' + esc(n.latest_bookmark) : '') + '</span>' +
    (n.stale_extra > 0 ? '<span class="badge">⚠ ' + n.stale_extra + ' newer bookmark' + (n.stale_extra === 1 ? '' : 's') + ' not yet absorbed</span>' : '') +
    '</div>' +
    '<div class="toc"></div>' +
    '<div class="note-body">' + mdSafe(n.markdown) + '</div>' +
    (sources.length ? '<details class="sources"><summary>' + sources.length + ' source bookmark' + (sources.length === 1 ? '' : 's') + '</summary>' +
      sources.map(srcRow).join('') + '</details>' : '') +
    '</article>';

  // In-note section jumper from its h2 headings.
  var heads = view.querySelectorAll('.note-body h2');
  var toc = view.querySelector('.toc');
  if (heads.length >= 2) {
    var links = '';
    heads.forEach(function (hd, i) {
      hd.id = 'sec-' + i;
      links += '<a href="#" data-sec="sec-' + i + '">' + hd.textContent + '</a>';
    });
    toc.innerHTML = links;
    toc.addEventListener('click', function (e) {
      var sec = e.target.dataset && e.target.dataset.sec;
      if (!sec) return;
      e.preventDefault();
      document.getElementById(sec).scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  } else {
    toc.remove();
  }
}
$('note-nav').addEventListener('click', function (e) {
  var item = e.target.closest ? e.target.closest('.nav-item') : null;
  if (!item) return;
  state.note = item.dataset.slug;
  location.hash = 'knowledge/' + encodeURIComponent(state.note);
  renderKnowledge();
});

/* ---- library tab ---- */
var topics = [];
DATA.bookmarks.forEach(function (b) { b.topics.forEach(function (t) { if (topics.indexOf(t) === -1) topics.push(t); }); });
topics.sort();
$('chips').innerHTML = topics.map(function (t) {
  return '<button class="chip" data-t="' + esc(t) + '">' + esc(t) + '</button>';
}).join('');
var authors = [];
DATA.bookmarks.forEach(function (b) { if (b.author && authors.indexOf(b.author) === -1) authors.push(b.author); });
authors.sort();
$('author').innerHTML += authors.map(function (a) {
  return '<option value="' + esc(a) + '">' + esc(a) + '</option>';
}).join('');

function deepBlocks(b) {
  var c = b.content || {};
  var out = '';
  if (c.quoted_text) out += '<div class="qt">❝ ' + esc(c.quoted_text) + '</div>';
  if (c.article_body) {
    out += '<details class="deep"><summary>📄 Read article (' + c.article_body.length + ' chars)</summary>' +
      '<div class="long"><p>' + esc(c.article_body).split(/\\n+/).join('</p><p>') + '</p></div></details>';
  }
  if (c.thread) {
    out += '<details class="deep"><summary>🧵 Read thread (' + (c.thread.length + 1) + ' tweets)</summary>' +
      '<div class="long"><ol class="thread"><li>' + esc(b.text) + '</li>' +
      c.thread.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ol></div></details>';
  }
  return out;
}
function card(b) {
  var links = b.links.map(function (l) {
    return '<a href="' + esc(l) + '" target="_blank" rel="noopener">' + esc(l) + '</a>';
  }).join('');
  var media = b.media.map(function (m) {
    var img = '<img loading="lazy" src="' + esc(m.thumb) + '" alt="">';
    if (!m.video_url) return img;
    var badge = '▶' + (m.duration_ms ? ' ' + fmtDur(m.duration_ms) : '');
    return '<a class="vid" href="' + esc(m.video_url) + '" target="_blank" rel="noopener">' + img + '<span>' + badge + '</span></a>';
  }).join('');
  var tags = b.topics.map(function (t) { return '<span>' + esc(t) + '</span>'; }).join('');
  var article = b.article ? '<div class="article-title">' + esc(b.article.title) + '</div>' : '';
  var quoted = (b.quoted_url && !(b.content && b.content.quoted_text))
    ? '<div class="links"><a href="' + esc(b.quoted_url) + '" target="_blank" rel="noopener">❝ ' + esc(b.quoted_url) + '</a></div>' : '';
  return '<article class="card">' +
    '<div class="who"><a href="' + esc(b.url) + '" target="_blank" rel="noopener">' +
    esc(b.author || b.author_name || 'unknown') + '</a>' +
    '<span class="when">' + fmtDate(b.created_at) + '</span></div>' +
    article +
    '<div class="text">' + esc(b.text) + '</div>' +
    deepBlocks(b) +
    quoted +
    (links ? '<div class="links">' + links + '</div>' : '') +
    (media ? '<div class="media">' + media + '</div>' : '') +
    '<div class="foot"><span>♥ ' + b.likes + ' · ↻ ' + b.retweets + '</span>' +
    '<span class="topics">' + tags + '</span></div>' +
    '</article>';
}
function renderLibrary() {
  var q = state.q.toLowerCase();
  var rows = DATA.bookmarks.filter(function (b) {
    if (state.author && b.author !== state.author) return false;
    if (state.topic && b.topics.indexOf(state.topic) === -1) return false;
    if (q) {
      var c = b.content || {};
      var hay = (b.text + ' ' + b.author + ' ' + b.author_name + ' ' +
        (b.article ? b.article.title + ' ' + (b.article.preview || '') : '') + ' ' +
        (c.article_body || '') + ' ' + (c.thread ? c.thread.join(' ') : '') + ' ' +
        (c.quoted_text || '') + ' ' + b.links.join(' ')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
  rows = rows.slice().sort(function (a, b) {
    return state.sort === 'likes'
      ? b.likes - a.likes
      : (b.created_at || b.captured_at).localeCompare(a.created_at || a.captured_at);
  });
  $('grid').innerHTML = rows.length
    ? rows.map(card).join('')
    : '<div id="empty-library">No bookmarks match.</div>';
}

/* ---- tabs & events ---- */
function setTab(tab) {
  state.tab = tab;
  location.hash = tab === 'knowledge' && state.note ? 'knowledge/' + encodeURIComponent(state.note) : tab;
  $('tab-knowledge').classList.toggle('on', tab === 'knowledge');
  $('tab-library').classList.toggle('on', tab === 'library');
  $('knowledge').classList.toggle('hidden', tab !== 'knowledge');
  $('library').classList.toggle('hidden', tab !== 'library');
  document.querySelectorAll('.lib-only').forEach(function (el) {
    el.classList.toggle('hidden', tab !== 'library');
  });
  render();
}
function render() {
  if (state.tab === 'knowledge') renderKnowledge();
  else renderLibrary();
}
$('tab-knowledge').addEventListener('click', function () { setTab('knowledge'); });
$('tab-library').addEventListener('click', function () { setTab('library'); });
$('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
$('author').addEventListener('change', function (e) { state.author = e.target.value; renderLibrary(); });
$('sort').addEventListener('change', function (e) { state.sort = e.target.value; renderLibrary(); });
$('chips').addEventListener('click', function (e) {
  var t = e.target.dataset && e.target.dataset.t;
  if (t === undefined) return;
  state.topic = state.topic === t ? '' : t;
  document.querySelectorAll('.chip').forEach(function (c) { c.classList.toggle('on', c.dataset.t === state.topic); });
  renderLibrary();
});
setTab(state.tab);
</script>
</body>
</html>
`;
