// Stillnotes backend: accounts, export allowance, cloud library, share links, Razorpay billing.
// Needs Node 22.13 or later. No npm packages.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { promisify } = require('node:util');
const { DatabaseSync } = require('node:sqlite');
const scrypt = promisify(crypto.scrypt);

const env = process.env;
const FREE_EXPORTS = 5, FREE_PAGES = 10, PRO_PAGES = 100, MAX_BODY = 60e6, DAY = 864e5;
const RAZORPAY = env.RAZORPAY_API || 'https://api.razorpay.com/v1';
const SITE = env.SITE_DIR || path.join(__dirname, '..', 'public');

const db = new DatabaseSync(env.DB_PATH || path.join(__dirname, 'stillnotes.db'));
db.exec(`
  PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL, pro_until INTEGER NOT NULL DEFAULT 0, sub_id TEXT);
  CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS exports (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, month TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (user_id, month));
  CREATE TABLE IF NOT EXISTS docs (user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, video_id TEXT NOT NULL, title TEXT NOT NULL, notebook TEXT NOT NULL, count INTEGER NOT NULL, frames TEXT NOT NULL, share TEXT UNIQUE, updated INTEGER NOT NULL, PRIMARY KEY (user_id, video_id));
`);
const one = (sql, ...a) => db.prepare(sql).get(...a);
const all = (sql, ...a) => db.prepare(sql).all(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

class Fail extends Error { constructor(status, message) { super(message); this.status = status; } }
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const month = () => new Date().toISOString().slice(0, 7);
const isPro = (u) => u.pro_until > Date.now();
const text = (v, max) => String(v ?? '').slice(0, max);

const hits = new Map();
setInterval(() => { for (const [k, h] of hits) if (h.until < Date.now()) hits.delete(k); }, 60e3).unref();
function limit(req, name, max) {
  // Behind a proxy the last forwarded address is the one the proxy itself saw.
  const ip = env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() : req.socket.remoteAddress;
  const key = name + ip;
  let h = hits.get(key);
  if (!h || h.until < Date.now()) hits.set(key, (h = { n: 0, until: Date.now() + 600e3 }));
  if (++h.n > max) throw new Fail(429, 'Too many tries. Wait ten minutes.');
}

async function rawBody(req) {
  const parts = [];
  let size = 0;
  for await (const p of req) {
    if ((size += p.length) > MAX_BODY) throw new Fail(413, 'These notes are too large to upload.');
    parts.push(p);
  }
  return Buffer.concat(parts);
}
async function json(req) {
  let v;
  try { v = JSON.parse(await rawBody(req)); } catch (e) { throw e instanceof Fail ? e : new Fail(400, 'Bad request.'); }
  if (!v || typeof v !== 'object') throw new Fail(400, 'Bad request.');
  return v;
}

function auth(req) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  const u = token && one('SELECT users.* FROM sessions JOIN users ON users.id = user_id WHERE sessions.hash = ? AND expires > ?', sha(token), Date.now());
  if (!u) throw new Fail(401, 'Please sign in.');
  return u;
}
function pro(req) {
  const u = auth(req);
  if (!isPro(u)) throw new Fail(402, 'The cloud library is part of Pro.');
  return u;
}
function session(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires < ?', Date.now());
  run('INSERT INTO sessions VALUES (?, ?, ?)', sha(token), userId, Date.now() + 90 * DAY);
  return { token };
}
async function credentials(req) {
  const b = await json(req);
  const email = text(b.email, 200).trim().toLowerCase(), password = String(b.password ?? '');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Fail(400, 'Enter a valid email.');
  if (password.length < 8 || password.length > 200) throw new Fail(400, 'Use a password of 8 to 200 characters.');
  return { email, password };
}

async function razorpay(route, body) {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) throw new Fail(503, 'Payments are not set up yet.');
  const res = await fetch(RAZORPAY + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Basic ' + Buffer.from(env.RAZORPAY_KEY_ID + ':' + env.RAZORPAY_KEY_SECRET).toString('base64') },
    body: JSON.stringify(body),
  });
  if (!res.ok) { console.error('Razorpay', res.status, await res.text()); throw new Fail(502, 'The payment service did not respond properly. Try again.'); }
  return res.json();
}

const shape = (d) => ({ videoId: d.video_id, title: d.title, notebook: d.notebook, frames: JSON.parse(d.frames) });
function cleanFrames(list) {
  if (!Array.isArray(list) || !list.length || list.length > 1000) throw new Fail(400, 'Nothing to save.');
  return list.map((f) => {
    if (!f || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(f.image) || !Number.isFinite(f.time)) throw new Fail(400, 'Bad frame.');
    return { id: /^[\w-]{1,64}$/.test(f.id) ? f.id : crypto.randomUUID(), time: f.time, note: text(f.note, 20000), label: ['key', 'test', 'again', 'done'].includes(f.label) ? f.label : '', auto: !!f.auto, erased: !!f.erased, image: f.image };
  });
}

const routes = {
  'POST /api/signup': async (req) => {
    limit(req, 'auth', 20);
    const { email, password } = await credentials(req);
    const id = crypto.randomUUID(), salt = crypto.randomBytes(16).toString('hex');
    const hash = (await scrypt(password, salt, 64)).toString('hex');
    if (one('SELECT 1 FROM users WHERE email = ?', email)) throw new Fail(409, 'That email already has an account.');
    run('INSERT INTO users (id, email, salt, hash) VALUES (?, ?, ?, ?)', id, email, salt, hash);
    return session(id);
  },
  'POST /api/login': async (req) => {
    limit(req, 'auth', 20);
    const { email, password } = await credentials(req);
    const u = one('SELECT * FROM users WHERE email = ?', email);
    const hash = await scrypt(password, u?.salt || 'none', 64);
    if (!u || !crypto.timingSafeEqual(hash, Buffer.from(u.hash, 'hex'))) throw new Fail(403, 'Wrong email or password.');
    return session(u.id);
  },
  'POST /api/logout': (req) => {
    run('DELETE FROM sessions WHERE hash = ?', sha((req.headers.authorization || '').replace(/^Bearer /, '')));
    return {};
  },
  'GET /api/me': (req) => {
    const u = auth(req), used = one('SELECT n FROM exports WHERE user_id = ? AND month = ?', u.id, month())?.n || 0;
    return { email: u.email, pro: isPro(u), proUntil: u.pro_until, renews: !!u.sub_id, exportsLeft: Math.max(0, FREE_EXPORTS - used) };
  },
  'DELETE /api/me': async (req) => {
    const u = auth(req);
    if (u.sub_id) throw new Fail(409, 'Cancel your subscription first.');
    run('DELETE FROM users WHERE id = ?', u.id);
    return {};
  },
  'POST /api/export': async (req) => {
    const u = auth(req), b = await json(req), pages = Number(b.pages);
    if (!(pages > 0)) throw new Fail(400, 'Nothing to export.');
    const max = isPro(u) ? PRO_PAGES : FREE_PAGES;
    if (b.kind === 'pdf' && pages > max) throw new Fail(402, `Your plan allows ${max} frames per PDF. Tick the ones you want.`);
    if (isPro(u)) return { watermark: false };
    const used = one('SELECT n FROM exports WHERE user_id = ? AND month = ?', u.id, month())?.n || 0;
    if (used >= FREE_EXPORTS) throw new Fail(402, `You have used your ${FREE_EXPORTS} free exports this month.`);
    run('INSERT INTO exports VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1', u.id, month());
    return { watermark: true };
  },
  'GET /api/docs': (req) => ({
    docs: all('SELECT video_id AS videoId, title, notebook, count, share, updated FROM docs WHERE user_id = ? ORDER BY updated DESC', auth(req).id),
  }),
  'GET /api/docs/:id': (req, id) => {
    const d = one('SELECT * FROM docs WHERE user_id = ? AND video_id = ?', auth(req).id, id);
    if (!d) throw new Fail(404, 'Not found.');
    return shape(d);
  },
  'PUT /api/docs/:id': async (req, id) => {
    const u = pro(req), b = await json(req), frames = cleanFrames(b.frames);
    run(`INSERT INTO docs (user_id, video_id, title, notebook, count, frames, updated) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT DO UPDATE SET title = excluded.title, notebook = excluded.notebook, count = excluded.count, frames = excluded.frames, updated = excluded.updated`,
      u.id, id, text(b.title, 300), text(b.notebook, 60), frames.length, JSON.stringify(frames), Date.now());
    return {};
  },
  'DELETE /api/docs/:id': (req, id) => { run('DELETE FROM docs WHERE user_id = ? AND video_id = ?', auth(req).id, id); return {}; },
  'POST /api/share/:id': (req, id) => {
    const u = pro(req);
    run('UPDATE docs SET share = COALESCE(share, ?) WHERE user_id = ? AND video_id = ?', crypto.randomBytes(18).toString('base64url'), u.id, id);
    const d = one('SELECT share FROM docs WHERE user_id = ? AND video_id = ?', u.id, id);
    if (!d) throw new Fail(404, 'Not found.');
    return d;
  },
  'DELETE /api/share/:id': (req, id) => { run('UPDATE docs SET share = NULL WHERE user_id = ? AND video_id = ?', auth(req).id, id); return {}; },
  'GET /api/shared/:id': (_req, id) => {
    const d = one('SELECT * FROM docs WHERE share = ?', id);
    if (!d) throw new Fail(404, 'This link is no longer shared.');
    return shape(d);
  },
  'POST /api/billing/checkout': async (req) => {
    const u = auth(req), yearly = (await json(req)).period === 'yearly';
    if (u.sub_id && isPro(u)) throw new Fail(409, 'You already have Pro.');
    const plan = yearly ? env.RAZORPAY_PLAN_YEARLY : env.RAZORPAY_PLAN_MONTHLY;
    if (!plan) throw new Fail(503, 'Payments are not set up yet.');
    const sub = await razorpay('/subscriptions', { plan_id: plan, total_count: yearly ? 10 : 120, notes: { user_id: u.id } });
    return { url: sub.short_url };
  },
  'POST /api/billing/cancel': async (req) => {
    const u = auth(req);
    if (!u.sub_id) throw new Fail(409, 'There is no subscription to cancel.');
    await razorpay(`/subscriptions/${encodeURIComponent(u.sub_id)}/cancel`, { cancel_at_cycle_end: 1 });
    run('UPDATE users SET sub_id = NULL WHERE id = ?', u.id);
    return { proUntil: u.pro_until };
  },
  'POST /api/billing/webhook': async (req) => {
    const raw = await rawBody(req);
    if (!env.RAZORPAY_WEBHOOK_SECRET) throw new Fail(503, 'Payments are not set up yet.');
    const want = Buffer.from(crypto.createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex'));
    const got = Buffer.from(String(req.headers['x-razorpay-signature'] || ''));
    if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw new Fail(400, 'Bad signature.');
    const ev = JSON.parse(raw), sub = ev.payload?.subscription?.entity, user = sub?.notes?.user_id;
    if (!user) return {};
    if (ev.event === 'subscription.charged' && sub.current_end) {
      // Two days of grace covers a renewal that is retried. MAX keeps late or repeated events harmless.
      run('UPDATE users SET pro_until = MAX(pro_until, ?) WHERE id = ?', sub.current_end * 1000 + 2 * DAY, user);
      if (sub.status === 'active') run('UPDATE users SET sub_id = ? WHERE id = ?', sub.id, user);
    } else if (['subscription.cancelled', 'subscription.completed', 'subscription.halted'].includes(ev.event)) {
      run('UPDATE users SET sub_id = NULL WHERE id = ? AND sub_id = ?', user, sub.id);
    }
    return {};
  },
};

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.zip': 'application/zip', '.txt': 'text/plain', '.xml': 'application/xml' };
function page(pathname, res) {
  const file = path.join(SITE, pathname.endsWith('/') ? pathname + 'index.html' : pathname);
  if (!file.startsWith(SITE + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) throw new Fail(404, 'Not found.');
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'x-content-type-options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  // Requests carry a bearer token, never a cookie, so any origin may call.
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', 'authorization, content-type');
  res.setHeader('access-control-allow-methods', 'GET, POST, PUT, DELETE');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let fn = routes[`${req.method} ${pathname}`], id;
    if (!fn) {
      const m = pathname.match(/^(\/api\/(?:docs|share|shared))\/([\w-]{1,64})$/);
      if (m) { fn = routes[`${req.method} ${m[1]}/:id`]; id = m[2]; }
    }
    if (!fn) {
      if (req.method === 'GET' && !pathname.startsWith('/api/')) return page(pathname, res);
      throw new Fail(404, 'Not found.');
    }
    const out = JSON.stringify(await fn(req, id));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(out);
  } catch (e) {
    const known = e instanceof Fail;
    if (!known) console.error(e);
    if (!res.headersSent) res.writeHead(known ? e.status : 500, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: known ? e.message : 'Something went wrong.' }));
  }
});
server.listen(env.PORT || 8787, () => console.log('Stillnotes server on port ' + server.address().port));
