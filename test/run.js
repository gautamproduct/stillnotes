// node test/run.js
const fs = require('fs'), assert = require('assert'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
require('../extension/detect.js');
require('../extension/export.js');
const { W, H, Board } = Detect;

const blank = (v = 20) => new Uint8Array(W * H).fill(v);
const box = (g, x, y, w = 24, h = 6, v = 230) => { g = g.slice(); for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j * W + i] = v; return g; };
function play(steps) {
  const b = new Board(), log = [];
  let n = 0;
  for (const [make, ticks] of steps) for (let t = 0; t < ticks; t++) {
    const r = b.tick(make(t));
    if (r.action) { const id = ['grew', 'popup', 'refine'].includes(r.action) ? r.target : 's' + ++n; log.push(r.action); b.saved(r.action, id); }
  }
  return { log, b };
}
const A = box(blank(), 5, 5), AB = box(A, 5, 20), ABC = box(AB, 5, 35), other = box(box(blank(), 60, 30), 50, 45);
const hold = (g, n = 8) => [() => g, n];
assert.deepEqual(play([hold(A)]).log, ['new']);
assert.deepEqual(play([hold(A), hold(AB)]).log, ['new', 'grew']);
assert.deepEqual(play([hold(A), hold(other), hold(A)]).log, ['new', 'new'], 'going back saves nothing twice');
assert.deepEqual(play([hold(AB), hold(box(AB, 60, 40, 20, 8)), hold(AB)]).log, ['new', 'grew', 'popup']);
const wiping = (t) => box(ABC, 5, 5, Math.min(24, (t + 1) * 5), 6, 20);
assert.deepEqual(play([hold(ABC), [wiping, 30]]).log, ['new', 'erased']);
// A presenter pacing in front of the board must not end up in the picture.
const pacing = play([[(t) => box(ABC, Math.round(40 + 30 * Math.sin(t)), 10, 14, 44, 120 + (t % 3) * 30), 40]]);
assert.equal(pacing.log[0], 'new');
assert(!pacing.log.includes('erased'));
assert.equal(pacing.b.comp.filter((v) => v >= 100 && v <= 200).length, 0, 'presenter pixels left out');
assert.deepEqual(play([[(t) => box(A, 60 + (t % 2) * 8, 10, 14, 44, 120), 10], [(t) => box(other, 5 + (t % 2) * 8, 10, 14, 44, 120), 10]]).log.filter((x) => x === 'erased'), [], 'a slide change is not an erase');
// Real chalkboards with uneven light, and a lecturer pacing quickly in front of them.
const photo = (n) => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', n + '.bin')));
const pace = (g) => (t) => { const cx = 57 + 25 * Math.sin(t * 1.05); return g.map((v, i) => (((i % W) - cx) / 7.5) ** 2 + ((((i / W) | 0) - 42) / 22.5) ** 2 < 1 ? 66 : v); };
const chalk = play([[pace(photo('board')), 45], hold(photo('damping'), 14)]);
assert(!chalk.log.includes('erased'), 'chalkboard change is not an erase: ' + chalk.log);
assert.equal(chalk.log.filter((x) => x === 'new').length, 2);
for (const speed of [0.35, 0.63, 0.8]) {
  const { log } = play([[(t) => pace(photo('board'))(t * speed / 1.05), 45], hold(photo('damping'), 14)]);
  assert.deepEqual(log.filter((x) => x === 'new' || x === 'erased'), ['new', 'new'], `pacing at ${speed}: ${log}`);
}
const during = play([[pace(photo('board')), 45]]).b.current.sig, clean = photo('board');
const wrong = during.filter((v, i) => v === 255 || Math.abs(v - clean[i]) > 12).length;
assert(wrong < W * H * 0.02, `lecturer left ${wrong} bad cells`);
// Someone exactly as bright as the board, told apart only by colour.
const same = new Board(), flat = blank(60);
let shirt = 0;
for (let t = 0; t < 45; t++) {
  const cx = 48 + 25 * Math.sin(t * 0.63), on = (i) => Math.abs((i % W) - cx) < 7;
  const r = same.tick(flat.slice(), blank(120).map((v, i) => (on(i) ? 100 : v)));
  if (r.action) same.saved(r.action, 's');
}
for (const v of same.compTint) if (v === 100) shirt++;
assert(shirt < W * H * 0.02, `same-brightness clothing left ${shirt} cells`);
// A board swapped for another must start afresh, not blend the two.
const swap = play([hold(photo('board'), 12), [pace(photo('damping')), 14]]), stale = photo('board'), fresh = photo('damping');
const mixed = swap.b.comp.filter((v, i) => v !== 255 && Math.abs(v - fresh[i]) > 28 && Math.abs(v - stale[i]) <= 12).length;
assert(mixed <= 5, `old board left in ${mixed} cells`);
// Someone who stood still while the page was saved is painted out once they leave.
const stood = new Board(), wall = photo('board'), man = (i) => i % W >= 38 && i % W < 42 && i >= 36 * W;
for (let t = 0; t < 40; t++) {
  const here = t < 10, r = stood.tick(wall.map((v, i) => (here && man(i) ? 120 : v)), blank(125).map((v, i) => (here && man(i) ? 100 : v)));
  if (r.action) stood.saved(r.action, 's');
}
assert(!stood.current.sig.some((v, i) => man(i) && v === 120), 'person painted out of the saved page');
// A lecturer who stands still long enough to be saved, then walks off, must be replaced by the clean board.
// Coming back and standing still again must not spoil it. Real people also sway a little.
for (const sway of [0, 0.6, 1.5]) {
  const b = new Board(), g0 = photo('board'), log = [];
  const inside = (i, cx) => { const x = i % W - cx, y = (i / W) | 0; return (x / 5.5) ** 2 + ((y - 19) / 7) ** 2 < 1 ? 2 : y > 28 && Math.abs(x) < 13 ? 1 : 0; };
  let tick = 0;
  const show = (at) => {
    const cx = at + sway * Math.sin(tick++ * 1.9);
    const r = b.tick(g0.map((v, i) => [v, 72, 24][inside(i, cx)]), blank(121).map((v, i) => [v, 111, 130][inside(i, cx)]));
    if (r.action) { log.push(r.action); b.saved(r.action, 's'); }
  };
  for (let t = 0; t < 7; t++) show(70);
  assert.deepEqual(log, ['new']);
  for (let t = 0; t < 20; t++) show(70 + t * 5);
  const bad = () => b.current.sig.filter((v, i) => v !== 255 && Math.abs(v - g0[i]) > 28).length;
  assert(bad() <= 10, `lecturer still in ${bad()} cells of the saved page: ${log}`);
  for (let t = 0; t < 8; t++) show(110 - t * 5);
  for (let t = 0; t < 30; t++) show(70);
  assert(bad() <= 10 && !log.includes('erased') && log.filter((x) => x === 'new').length === 1, `standing lecturer spoiled the page: ${bad()} ${log}`);
}
// A picture that is taken off a slide in one go is not a person leaving.
{
  const pic = box(ABC, 55, 10, 30, 30, 120), { log } = play([hold(pic, 10), hold(ABC, 6)]);
  assert(!log.includes('refine'), 'picture removed from slide: ' + log);
}
// Slides that share a title bar, frame and logo: a new one is saved within a few seconds, not after a long wait.
{
  const b = new Board(), log = [], at = [];
  const N = W * H;
  const base = Uint8Array.from({ length: N }, (_, i) => { const x = i % W, y = (i / W) | 0; return x < 2 || x > W - 3 || y < 2 || y > H - 3 || (y > 5 && y < 9 && x > 6 && x < 30 && x % 2) ? 60 : 245; });
  const slide = (k) => base.map((v, i) => { const x = i % W, y = (i / W) | 0; return y > 12 && y < 44 && (k ? x > 46 && x < 88 && (x + y) % 4 < 2 : x > 6 && x < 44 && (x + 3 * y) % 4 < 2) ? 110 : v; });
  for (let t = 0; t < 26; t++) { const r = b.tick(slide(t >= 12 ? 1 : 0), blank(128)); if (r.action) { log.push(r.action); at.push(t); b.saved(r.action, 's' + t); } }
  assert.deepEqual(log, ['new', 'new'], 'same-template slides: ' + log);
  assert(at[1] - 12 <= 7, `new slide took ${at[1] - 12} ticks`);
}
let seed = 1;
const noise = () => blank().map(() => ((seed = (seed * 48271) % 2147483647) >> 8) & 127);
assert.deepEqual(play([[noise, 20]]).log, [], 'moving footage is ignored');

assert.equal(Exporter.stamp(3725), '1:02:05');
assert.equal(Exporter.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stillnotes-'));
  const image = 'data:image/jpeg;base64,/9j/';
  const { md, images } = Exporter.markdown({ videoId: 'abc', title: 'T' }, [{ time: 61, note: 'n', label: 'key', image }], 'obsidian');
  assert(md.includes('t=61s') && md.includes('#key'));
  fs.writeFileSync(tmp + '/a.zip', Buffer.from(await Exporter.zip([{ name: 'n.md', data: md }, ...images]).arrayBuffer()));
  execFileSync('unzip', ['-tq', tmp + '/a.zip']);

  // Backend, with a stand-in for Razorpay.
  const sent = [];
  const pay = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)).on('end', () => { sent.push([req.url, JSON.parse(b)]); res.end(JSON.stringify({ id: 'sub_1', short_url: 'https://pay.test/x' })); }); });
  await new Promise((r) => pay.listen(0, r));
  const srv = spawn(process.execPath, [path.join(__dirname, '../server/server.js')], { env: { PATH: process.env.PATH, PORT: '18787', DB_PATH: tmp + '/t.db', RAZORPAY_API: 'http://localhost:' + pay.address().port, RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w', RAZORPAY_PLAN_MONTHLY: 'pm', RAZORPAY_PLAN_YEARLY: 'py' }, stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    await new Promise((r) => srv.stdout.once('data', r));
    const call = async (method, url, token, body, headers = {}) => {
      const res = await fetch('http://localhost:18787' + url, { method, headers: { ...(token && { authorization: 'Bearer ' + token }), ...headers }, body: body && (typeof body === 'string' ? body : JSON.stringify(body)) });
      return [res.status, await res.json()];
    };
    const hook = (event, entity) => {
      const raw = JSON.stringify({ event, payload: { subscription: { entity } } });
      return call('POST', '/api/billing/webhook', null, raw, { 'x-razorpay-signature': crypto.createHmac('sha256', 'w').update(raw).digest('hex') });
    };
    const who = { email: 'a@example.test', password: crypto.randomUUID() };
    const [, { token }] = await call('POST', '/api/signup', null, who);
    const [, { token: rival }] = await call('POST', '/api/signup', null, { ...who, email: 'b@example.test' });
    assert.equal((await call('POST', '/api/signup', null, who))[0], 409);
    assert.equal((await call('POST', '/api/login', null, { ...who, password: 'wrong-one' }))[0], 403);
    assert.equal((await call('POST', '/api/login', null, who))[0], 200);
    assert.equal((await call('GET', '/api/me', 'nope'))[0], 401);

    assert.equal((await call('POST', '/api/export', token, { kind: 'pdf', pages: 11 }))[0], 402);
    for (let i = 0; i < 5; i++) assert.deepEqual(await call('POST', '/api/export', token, { kind: 'pdf', pages: 3 }), [200, { watermark: true }]);
    assert.equal((await call('POST', '/api/export', token, { kind: 'pdf', pages: 3 }))[0], 402);
    const doc = { title: 'T', notebook: 'N', frames: [{ id: 'f1', time: 3, note: 'hi', label: 'key', image }] };
    assert.equal((await call('PUT', '/api/docs/vid1', token, doc))[0], 402);

    assert.equal((await call('POST', '/api/billing/checkout', token, { period: 'yearly' }))[1].url, 'https://pay.test/x');
    assert.equal(sent[0][1].plan_id, 'py');
    const entity = { id: 'sub_1', status: 'active', current_end: Math.floor(Date.now() / 1000) + 864000, notes: sent[0][1].notes };
    assert.equal((await call('POST', '/api/billing/webhook', null, '{}', { 'x-razorpay-signature': 'bad' }))[0], 400);
    assert.equal((await hook('subscription.charged', entity))[0], 200);
    assert.equal((await call('GET', '/api/me', token))[1].pro, true);
    assert.deepEqual((await call('POST', '/api/export', token, { kind: 'pdf', pages: 90 }))[1], { watermark: false });

    assert.equal((await call('PUT', '/api/docs/vid1', token, doc))[0], 200);
    assert.equal((await call('PUT', '/api/docs/vid1', token, { ...doc, frames: [{ time: 1, image: 'https://evil.test/x' }] }))[0], 400);
    assert.equal((await call('GET', '/api/docs/vid1', rival))[0], 404, 'other people cannot read it');
    const [, { share }] = await call('POST', '/api/share/vid1', token);
    assert.equal((await call('GET', '/api/shared/' + share))[1].frames[0].note, 'hi');
    await call('DELETE', '/api/share/vid1', token);
    assert.equal((await call('GET', '/api/shared/' + share))[0], 404);

    assert.equal((await call('DELETE', '/api/me', token))[0], 409);
    assert.equal((await call('POST', '/api/billing/cancel', token))[0], 200);
    assert.equal((await call('GET', '/api/me', token))[1].pro, true, 'keeps paid time after cancelling');
    assert.equal((await call('DELETE', '/api/me', token))[0], 200);
    assert.equal((await call('GET', '/api/me', token))[0], 401);
    assert.equal((await call('GET', '/..%2fserver%2fserver.js'))[0], 404, 'no reading outside the site folder');
  } finally { srv.kill(); pay.close(); }
  console.log('all tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
