const { API_URL } = STILLNOTES;
const $ = (id) => document.getElementById(id);
const LABELS = { key: 'Key idea', test: 'On the test', again: 'Watch again', done: 'Got it' };
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
for (const n of document.querySelectorAll('[data-cloud]')) n.hidden = !API_URL;
for (const n of document.querySelectorAll('[data-local]')) n.hidden = !!API_URL;

async function api(path, method = 'GET', body) {
  const token = localStorage.token;
  let res;
  try {
    res = await fetch(API_URL + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('Could not reach the server. Try again shortly.'); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) delete localStorage.token;
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
const stamp = (s) => { s = Math.floor(s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function sheet(doc) {
  return doc.frames.map((f) => el('article', { className: 'frame' },
    el('img', { src: f.image, alt: `Frame at ${stamp(f.time)}`, loading: 'lazy' }),
    el('p', {}, el('a', { href: `https://www.youtube.com/watch?v=${doc.videoId}&t=${Math.floor(f.time)}s`, textContent: '▶ ' + stamp(f.time) }), ' ' + (LABELS[f.label] || '')),
    el('p', { className: 'text', textContent: f.note })));
}
// After a download starts, show the install steps (on pages that have them).
addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a[download]'), steps = $('install');
  if (a && steps && !steps.contains(a)) setTimeout(() => { steps.classList.add('got'); steps.scrollIntoView(); }, 600);
});
