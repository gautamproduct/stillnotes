const say = (t) => ($('status').textContent = t);
const on = (id, fn) => ($(id).onclick = async () => { try { say(''); await fn(); } catch (e) { say(e.message); } });
const shareUrl = (t) => new URL('shared.html?t=' + t, location.href).href;

async function refresh() {
  if (!API_URL) return;
  const signedIn = !!localStorage.token;
  $('login').hidden = signedIn;
  $('in').hidden = !signedIn;
  if (!signedIn) return $('view').replaceChildren();
  let me, docs;
  try { me = await api('/api/me'); ({ docs } = await api('/api/docs')); }
  catch (e) { if (!localStorage.token) refresh(); return say(e.message); }
  $('who').textContent = `${me.email} · ` + (me.pro ? `Pro until ${new Date(me.proUntil).toLocaleDateString()}${me.renews ? ', renews automatically' : ''}` : `Free, ${me.exportsLeft} exports left this month`);
  $('buy').hidden = me.pro;
  $('cancel').hidden = !me.renews;
  const books = [...new Set(docs.map((d) => d.notebook))].sort();
  $('docs').replaceChildren(...(docs.length ? books.flatMap((b) => [el('h3', { textContent: b || 'No notebook' }), ...docs.filter((d) => d.notebook === b).map(row)])
    : [el('p', { textContent: 'Empty for now. Press "Save to cloud" in the extension on Pro.' })]));
}
function row(d) {
  const act = (label, fn) => { const b = el('button', { textContent: label }); b.onclick = async () => { try { await fn(); } catch (e) { say(e.message); } }; return b; };
  const kids = [el('b', { textContent: d.title }), ` ${d.count} frames `,
    act('View', async () => { const doc = await api('/api/docs/' + d.videoId); $('view').replaceChildren(el('h2', { textContent: doc.title }), ...sheet(doc)); $('view').scrollIntoView(); }),
    act(d.share ? 'Stop sharing' : 'Create share link', async () => { await api('/api/share/' + d.videoId, d.share ? 'DELETE' : 'POST'); refresh(); }),
    act('Delete', async () => { if (confirm(`Delete "${d.title}" from the cloud?`)) { await api('/api/docs/' + d.videoId, 'DELETE'); $('view').replaceChildren(); refresh(); } })];
  if (d.share) kids.push(el('br'), el('a', { href: shareUrl(d.share), textContent: shareUrl(d.share) }));
  return el('p', { className: 'doc' }, ...kids);
}
$('login').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    localStorage.token = (await api('/api/' + (e.submitter?.value || 'login'), 'POST', { email: f.get('email'), password: f.get('password') })).token;
    e.target.reset(); say(''); refresh();
  } catch (err) { say(err.message); }
};
for (const period of ['monthly', 'yearly']) on(period, async () => { location.href = (await api('/api/billing/checkout', 'POST', { period })).url; });
on('cancel', async () => { if (!confirm('Cancel Pro? You keep it until the end of the paid period.')) return; await api('/api/billing/cancel', 'POST'); refresh(); });
on('logout', async () => { await api('/api/logout', 'POST'); delete localStorage.token; refresh(); });
on('erase', async () => { if (!confirm('Delete your account and everything in your cloud library? This cannot be undone.')) return; await api('/api/me', 'DELETE'); delete localStorage.token; refresh(); });
refresh();
