const $ = (id) => document.getElementById(id);
const { LABELS, stamp, slug, markdown, zip, notesPdf } = Exporter;
const { API_URL, SITE_URL } = STILLNOTES;
const db = chrome.storage.local;
let videoId = null, doc = null, pinned = false, token = null;
const picked = new Set();

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};
const options = (first) => [new Option(first, ''), ...Object.entries(LABELS).map(([v, t]) => new Option(t, v))];
let hush;
const say = (t) => {
  $('status').textContent = t;
  clearTimeout(hush);
  if (t && !t.endsWith('…')) hush = setTimeout(() => say(''), 5000);
};
const countPicked = () => {
  const n = visible().filter((f) => picked.has(f.id)).length;
  $('export').querySelector('summary').textContent = n ? `Export ${n}` : 'Export';
};
const plural = (n) => `${n} frame${n === 1 ? '' : 's'}`;
async function send(msg) {
  const res = await chrome.runtime.sendMessage(msg);
  if (!res?.ok) say('Could not save: ' + (res?.error || 'unknown error'));
  return res;
}
// Runs a button's work and shows any failure instead of losing it.
const guard = (fn) => async (...args) => { try { await fn(...args); } catch (e) { say(e.message); } };

async function api(path, method = 'GET', body) {
  let res;
  try {
    res = await fetch(API_URL + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Could not reach the Stillnotes server.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { token = null; await db.remove('token'); account(); }
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}
function idFrom(url = '') {
  try {
    const u = new URL(url);
    return u.pathname === '/watch' ? u.searchParams.get('v') : (u.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/) || [])[1] || null;
  } catch { return null; }
}
async function toTab(msg) {
  try { await chrome.tabs.sendMessage((await activeTab()).id, msg); say(''); }
  catch { say('Reload the YouTube tab, then try again.'); }
}

const visible = () => (doc?.frames || []).filter((f) => !$('filter').value || f.label === $('filter').value);
async function withImages(frames) {
  const got = await db.get(frames.map((f) => 'i:' + f.id));
  return frames.map((f) => ({ ...f, image: got['i:' + f.id] })).filter((f) => f.image);
}

function card(f) {
  const vid = doc.videoId;
  const img = el('img', { alt: `Frame at ${stamp(f.time)}` });
  const pick = el('input', { type: 'checkbox', checked: picked.has(f.id), ariaLabel: `Select frame at ${stamp(f.time)}` });
  pick.onchange = () => { pick.checked ? picked.add(f.id) : picked.delete(f.id); countPicked(); };
  const time = el('button', { className: 'time', textContent: '▶ ' + stamp(f.time), title: 'Jump to this moment' });
  img.onclick = time.onclick = async () => {
    const tab = await activeTab();
    if (idFrom(tab?.url) === vid) toTab({ type: 'seek', time: f.time });
    else chrome.tabs.create({ url: Exporter.link(vid, f.time) });
  };
  const label = el('select', { ariaLabel: 'Label' }, ...options('No label'));
  label.onchange = () => send({ type: 'edit', videoId: vid, id: f.id, patch: { label: label.value } });
  const del = el('button', { className: 'quiet', textContent: '✕', ariaLabel: 'Delete frame', title: 'Delete frame' });
  del.onclick = () => {
    if (!confirm('Delete this frame and its note?')) return;
    picked.delete(f.id);
    send({ type: 'remove', videoId: vid, id: f.id });
  };
  const note = el('textarea', { value: f.note, placeholder: 'Write a note…', ariaLabel: 'Note' });
  let timer = null;
  const flush = () => {
    if (!timer) return;
    clearTimeout(timer);
    timer = null;
    send({ type: 'edit', videoId: vid, id: f.id, patch: { note: note.value } }).finally(() => { if (!timer) delete note.dataset.unsaved; });
  };
  note.oninput = () => { note.dataset.unsaved = '1'; clearTimeout(timer); timer = setTimeout(flush, 300); };
  note.onblur = flush;
  addEventListener('pagehide', flush);
  const tag = el('span', { className: 'tag' });
  const node = el('div', { className: 'card' }, el('div', { className: 'shot' }, img, time, tag), note, el('div', { className: 'meta' }, pick, label, del));
  node.dataset.id = f.id;
  return node;
}

function refresh(node, f) {
  const img = node.querySelector('img'), rev = String(f.rev || 0);
  if (img.dataset.rev !== rev) {
    img.dataset.rev = rev;
    db.get('i:' + f.id).then((r) => (img.src = r['i:' + f.id] || ''));
  }
  node.dataset.label = f.label;
  node.querySelector('.meta select').value = f.label;
  const tag = node.querySelector('.tag');
  tag.textContent = f.erased ? 'Before erase' : 'Auto';
  tag.hidden = !f.auto;
  const note = node.querySelector('textarea');
  if (note !== document.activeElement && !note.dataset.unsaved) note.value = f.note;
}

// Reuse existing cards so typing in a note isn't interrupted by a redraw.
function render() {
  $('title').textContent = doc?.title || (videoId ? 'No captures yet' : 'Open a YouTube video to start');
  if ($('notebook') !== document.activeElement) $('notebook').value = doc?.notebook || '';
  $('notebook').disabled = $('save-cloud').disabled = !doc;
  $('tools').hidden = !doc;
  $('empty').hidden = !!doc;
  $('export').hidden = !doc;
  countPicked();
  const list = $('frames');
  const have = new Map([...list.children].map((n) => [n.dataset.id, n]));
  const nodes = visible().map((f) => {
    const n = have.get(f.id) || card(f);
    refresh(n, f);
    return n;
  });
  for (const n of have.values()) if (!nodes.includes(n)) n.remove();
  nodes.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] || null); });
}

let loads = 0;
async function load() {
  const mine = ++loads;
  const id = pinned ? videoId : idFrom((await activeTab())?.url);
  const key = 'v:' + id;
  const found = id ? (await db.get(key))[key] || null : null;
  if (mine !== loads) return; // a newer load is on its way
  if (id !== videoId) picked.clear();
  videoId = id;
  doc = found;
  $('capture').disabled = pinned || !id;
  render();
}

async function allDocs() {
  return Object.entries(await db.get(null)).filter(([k]) => k.startsWith('v:')).map(([, v]) => v).sort((a, b) => b.updated - a.updated);
}
async function library() {
  const all = await allDocs();
  const books = [...new Set(all.map((v) => v.notebook || ''))].sort();
  $('notebooks').replaceChildren(...books.filter(Boolean).map((b) => new Option(b)));
  $('videos').replaceChildren(...(all.length ? books.flatMap((book) => [
    el('h2', { textContent: book || 'No notebook' }),
    ...all.filter((v) => (v.notebook || '') === book).map((v) => {
      const b = el('button', { className: 'video' }, el('b', { textContent: v.title }), el('br'), plural(v.frames.length));
      b.onclick = () => { pinned = true; videoId = v.videoId; picked.clear(); show('now'); load(); };
      const del = el('button', { className: 'quiet', textContent: '✕', ariaLabel: 'Delete video notes' });
      del.onclick = async () => {
        if (confirm(`Delete all notes for "${v.title}" from this browser?`)) { await send({ type: 'removeDoc', videoId: v.videoId }); library(); }
      };
      return el('div', { className: 'entry' }, b, del);
    }),
  ]) : [el('p', { textContent: 'Nothing saved yet.' })]));
}

function show(which) {
  say('');
  for (const n of ['now', 'lib', 'more']) {
    $(n).hidden = n !== which;
    $('tab-' + n).classList.toggle('on', n === which);
  }
  if (which === 'lib') library();
  if (which === 'more') account();
}

function download(blob, name) {
  const a = el('a', { href: URL.createObjectURL(blob), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

for (const b of $('export').querySelectorAll('[data-kind]')) b.onclick = guard(async () => {
  const kind = b.dataset.kind;
  $('export').open = false;
  const shown = visible(), some = shown.filter((f) => picked.has(f.id));
  const frames = await withImages(some.length ? some : shown);
  if (!frames.length) return say('Nothing to export yet.');
  let watermark = false;
  if (API_URL) {
    if (!token) { show('more'); return say('Sign in to export.'); }
    ({ watermark } = await api('/api/export', 'POST', { kind, pages: frames.length }));
  }
  say('Exporting…');
  const name = slug(doc.title);
  if (kind === 'pdf') download(await notesPdf(doc, frames, watermark), name + '.pdf');
  else {
    const { md, images } = markdown(doc, frames, kind);
    const folder = kind === 'obsidian' ? name + '/' : '';
    download(zip([{ name: folder + name + '.md', data: md }, ...images.map((i) => ({ name: folder + i.name, data: i.data }))]), `${name} (${kind}).zip`);
  }
  say(`Exported ${plural(frames.length)}.`);
});

// ---- Account and cloud, only when a backend is configured ----
async function account() {
  if (!API_URL) return;
  $('login').hidden = !!token;
  $('account').hidden = !token;
  $('web').hidden = !SITE_URL;
  if (!token) return;
  try {
    const me = await api('/api/me');
    $('who').textContent = `${me.email} · ${me.pro ? 'Pro' : `Free, ${me.exportsLeft} exports left this month`}`;
  } catch (e) { say(e.message); }
}
$('login').onsubmit = guard(async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const res = await api('/api/' + (e.submitter?.value || 'login'), 'POST', { email: f.get('email'), password: f.get('password') });
  token = res.token;
  await db.set({ token });
  e.target.reset();
  say('');
  account();
});
$('logout').onclick = guard(async () => {
  await api('/api/logout', 'POST').catch(() => {});
  token = null;
  await db.remove('token');
  account();
});
$('web').onclick = () => chrome.tabs.create({ url: SITE_URL.replace(/\/$/, '') + '/account.html' });
$('save-cloud').onclick = guard(async () => {
  if (!token) { show('more'); return say('Sign in to save to the cloud.'); }
  say('Saving…');
  const frames = (await withImages(doc.frames)).map(({ sig, rev, ...f }) => f);
  await api('/api/docs/' + doc.videoId, 'PUT', { title: doc.title, notebook: doc.notebook || '', frames });
  say('Saved to your cloud library.');
});
$('pull').onclick = guard(async () => {
  if (!token) { show('more'); return say('Sign in to get your cloud notes.'); }
  const have = new Set((await allDocs()).map((d) => d.videoId));
  const { docs } = await api('/api/docs');
  const missing = docs.filter((d) => !have.has(d.videoId));
  for (const d of missing) await send({ type: 'import', videoId: d.videoId, doc: await api('/api/docs/' + d.videoId) });
  await library();
  say(missing.length ? `Added ${missing.length} from the cloud.` : 'Everything in the cloud is already here.');
});

for (const n of document.querySelectorAll('[data-cloud]')) n.hidden = !API_URL;
addEventListener('click', (e) => { if (!$('export').contains(e.target)) $('export').open = false; });
addEventListener('keydown', (e) => { if (e.key === 'Escape') $('export').open = false; });
$('filter').append(...options('All labels'));
$('filter').onchange = render;
$('capture').onclick = () => toTab({ type: 'capture' });
$('notebook').onchange = async () => { await send({ type: 'notebook', videoId, notebook: $('notebook').value.trim().slice(0, 60) }); library(); };
$('tab-now').onclick = () => { pinned = false; show('now'); load(); };
$('tab-lib').onclick = () => show('lib');
$('tab-more').onclick = () => show('more');
for (const k of ['auto', 'ctrlS']) $(k).onchange = () => db.set({ [k]: $(k).checked });
db.get(['auto', 'ctrlS', 'token']).then((s) => { $('auto').checked = !!s.auto; $('ctrlS').checked = !!s.ctrlS; token = s.token || null; });
chrome.storage.onChanged.addListener((c) => { if (Object.keys(c).some((k) => k.startsWith('v:'))) load(); });
chrome.tabs.onActivated.addListener(() => { pinned = false; load(); });
chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (info.url && tab.active) { pinned = false; load(); } });
library();
load();
