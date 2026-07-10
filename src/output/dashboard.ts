import fs from 'node:fs';
import path from 'node:path';
import { getAll } from '../store';
import type { Store } from '../types';

/** Render the whole store into a self-contained, searchable HTML page. */
export function renderDashboard(store: Store, handle?: string): string {
  const data = getAll(store);
  // <-escape so no `</script>` in the payload can break out of the tag.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  return TEMPLATE.replace('__DATA__', json)
    .replace('__UPDATED__', new Date().toISOString().slice(0, 16).replace('T', ' '))
    .replaceAll('__TITLE__', handle ? `xmarks · @${handle}` : 'xmarks');
}

export function writeDashboard(store: Store, file: string, handle?: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderDashboard(store, handle));
  return file;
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
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #101114; --card: #1a1c20; --text: #e7e8ea; --muted: #9ca3af;
      --accent: #60a5fa; --chip: #2a2d33; --chip-on: #1d4ed8; --border: #2a2d33;
    }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text);
    font: 15px/1.5 -apple-system, "Segoe UI", Roboto, sans-serif; }
  header { padding: 20px 24px 8px; max-width: 960px; margin: 0 auto; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { color: var(--muted); font-size: 13px; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 4px; align-items: center; }
  input[type=search], select {
    background: var(--card); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 8px 12px; font-size: 14px; min-width: 200px;
  }
  input[type=search] { flex: 1; }
  #chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 0 2px; }
  .chip { background: var(--chip); border: none; border-radius: 999px; padding: 4px 12px;
    font-size: 12.5px; cursor: pointer; color: var(--text); }
  .chip.on { background: var(--chip-on); color: #fff; }
  main { max-width: 960px; margin: 0 auto; padding: 8px 24px 48px;
    display: grid; grid-template-columns: repeat(auto-fill, minmax(288px, 1fr)); gap: 14px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px;
    padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; overflow-wrap: anywhere; }
  .who { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
  .who a { color: var(--accent); text-decoration: none; font-weight: 600; }
  .when { color: var(--muted); white-space: nowrap; }
  .text { white-space: pre-wrap; }
  .links a { display: block; color: var(--accent); font-size: 13px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-decoration: none; }
  .media { display: flex; gap: 6px; overflow-x: auto; }
  .media img { height: 90px; border-radius: 8px; }
  .media a.vid { position: relative; display: inline-block; }
  .media a.vid span { position: absolute; left: 6px; bottom: 6px; background: rgba(0,0,0,.7);
    color: #fff; font-size: 11px; padding: 2px 7px; border-radius: 999px; }
  .article { font-weight: 600; }
  .article::before { content: "📄 "; }
  .foot { display: flex; justify-content: space-between; align-items: center;
    color: var(--muted); font-size: 12.5px; margin-top: auto; }
  .topics span { background: var(--chip); border-radius: 999px; padding: 2px 9px; margin-right: 4px; }
  #empty { color: var(--muted); padding: 40px 24px; text-align: center; grid-column: 1 / -1; }
</style>
</head>
<body>
<header>
  <h1>__TITLE__</h1>
  <div class="meta"><span id="count"></span> bookmarks · updated __UPDATED__ UTC</div>
  <div class="controls">
    <input id="q" type="search" placeholder="Search text, authors, links…">
    <select id="author"><option value="">All authors</option></select>
    <select id="sort">
      <option value="date">Newest first</option>
      <option value="likes">Most liked</option>
    </select>
  </div>
  <div id="chips"></div>
</header>
<main id="grid"></main>
<script id="data" type="application/json">__DATA__</script>
<script>
const DATA = JSON.parse(document.getElementById('data').textContent);
const state = { q: '', author: '', topic: '', sort: 'date' };
const $ = (id) => document.getElementById(id);

const topics = [...new Set(DATA.flatMap((b) => b.topics))].sort();
$('chips').innerHTML = topics.map((t) =>
  '<button class="chip" data-t="' + esc(t) + '">' + esc(t) + '</button>').join('');
const authors = [...new Set(DATA.map((b) => b.author).filter(Boolean))].sort();
$('author').innerHTML += authors.map((a) =>
  '<option value="' + esc(a) + '">' + esc(a) + '</option>').join('');

$('q').addEventListener('input', (e) => { state.q = e.target.value.toLowerCase(); render(); });
$('author').addEventListener('change', (e) => { state.author = e.target.value; render(); });
$('sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
$('chips').addEventListener('click', (e) => {
  const t = e.target.dataset && e.target.dataset.t;
  if (t === undefined) return;
  state.topic = state.topic === t ? '' : t;
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c.dataset.t === state.topic));
  render();
});

function esc(s) {
  return String(s).replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}
function fmtDate(iso) { return iso ? iso.slice(0, 10) : ''; }
function fmtDur(ms) {
  const t = Math.round(ms / 1000);
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
}

function card(b) {
  const links = b.links.map((l) =>
    '<a href="' + esc(l) + '" target="_blank" rel="noopener">' + esc(l) + '</a>').join('');
  const media = b.media.map((m) => {
    const img = '<img loading="lazy" src="' + esc(m.thumb) + '" alt="">';
    if (!m.video_url) return img;
    const badge = '▶' + (m.duration_ms ? ' ' + fmtDur(m.duration_ms) : '');
    return '<a class="vid" href="' + esc(m.video_url) + '" target="_blank" rel="noopener">' +
      img + '<span>' + badge + '</span></a>';
  }).join('');
  const tags = b.topics.map((t) => '<span>' + esc(t) + '</span>').join('');
  const article = b.article
    ? '<div class="article">' + esc(b.article.title) + '</div>' +
      (b.article.preview ? '<div class="text">' + esc(b.article.preview) + '</div>' : '')
    : '';
  const quoted = b.quoted_url
    ? '<div class="links"><a href="' + esc(b.quoted_url) + '" target="_blank" rel="noopener">❝ ' +
      esc(b.quoted_url) + '</a></div>'
    : '';
  return '<article class="card">' +
    '<div class="who"><a href="' + esc(b.url) + '" target="_blank" rel="noopener">' +
      esc(b.author || b.author_name || 'unknown') + '</a>' +
      '<span class="when">' + fmtDate(b.created_at) + '</span></div>' +
    article +
    '<div class="text">' + esc(b.text) + '</div>' +
    quoted +
    (links ? '<div class="links">' + links + '</div>' : '') +
    (media ? '<div class="media">' + media + '</div>' : '') +
    '<div class="foot"><span>♥ ' + b.likes + ' · ↻ ' + b.retweets + '</span>' +
      '<span class="topics">' + tags + '</span></div>' +
    '</article>';
}

function render() {
  let rows = DATA.filter((b) => {
    if (state.author && b.author !== state.author) return false;
    if (state.topic && !b.topics.includes(state.topic)) return false;
    if (state.q) {
      const hay = (b.text + ' ' + b.author + ' ' + b.author_name + ' ' +
        (b.article ? b.article.title + ' ' + (b.article.preview || '') : '') + ' ' +
        b.links.join(' ')).toLowerCase();
      if (!hay.includes(state.q)) return false;
    }
    return true;
  });
  rows = rows.slice().sort((a, b) => state.sort === 'likes'
    ? b.likes - a.likes
    : (b.created_at || b.captured_at).localeCompare(a.created_at || a.captured_at));
  $('count').textContent = rows.length === DATA.length
    ? DATA.length : rows.length + ' / ' + DATA.length;
  $('grid').innerHTML = rows.length
    ? rows.map(card).join('')
    : '<div id="empty">No bookmarks match.</div>';
}
render();
</script>
</body>
</html>
`;
