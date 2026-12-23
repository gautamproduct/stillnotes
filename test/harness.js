// node test/harness.js, then open http://localhost:8790/watch?v=test123
// Runs the real extension files against a simulated lecture, with a small stand-in for Chrome's APIs.
const http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f));
const page = `<!doctype html><title>Why bridges sway: resonance and damping - YouTube</title><style>body{margin:0;display:flex;font:14px system-ui}iframe{width:400px;height:100vh;border:0}video{width:640px}h1{display:none}.shot body{background:#0f0f0f;color:#fff}.shot video{width:calc(100vw - 448px);margin:24px 24px 0;border-radius:12px}.shot h1{display:block;font:600 22px system-ui;margin:16px 24px}.shot .ytp-right-controls,.shot #phase{display:none!important}</style><script>if(location.search.includes('shot'))document.documentElement.className='shot'</script>
<div><video muted></video><h1>Why bridges sway: resonance and damping</h1><div class="ytp-right-controls" style="background:#222;height:40px"></div><p id="phase"></p></div><iframe id="panel"></iframe><iframe id="bg" hidden></iframe>
<script>
const data = {}, changed = [], toBg = [], toTab = [], copy = (x) => x === undefined ? x : JSON.parse(JSON.stringify(x));
const ev = (list) => ({ addListener: (f) => list.push(f) });
const deliver = (list, msg) => new Promise((ok) => list.forEach((f) => f(copy(msg), {}, (r) => ok(copy(r)))));
const make = (inbox) => ({
  runtime: { id: 'x', onMessage: ev(inbox), onInstalled: ev([]), sendMessage: (m) => deliver(toBg, m) },
  storage: { onChanged: ev(changed), local: {
    get: async (k) => copy(k === null ? data : Object.fromEntries([].concat(k).filter((x) => x in data).map((x) => [x, data[x]]))),
    set: async (o) => { Object.assign(data, copy(o)); const c = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: v }])); changed.forEach((f) => f(c)); },
    remove: async (k) => { const c = {}; for (const x of [].concat(k)) { delete data[x]; c[x] = {}; } changed.forEach((f) => f(c)); } } },
  tabs: { query: async () => [{ id: 1, url: 'https://www.youtube.com/watch?v=test123' }], sendMessage: (_i, m) => deliver(toTab, m), create: (o) => (window.opened = o.url), onActivated: ev([]), onUpdated: ev([]) },
  commands: { onCommand: ev([]) }, scripting: {} });
window.stubs = { bg: make(toBg), panel: make([]) };
window.chrome = make(toTab);
window.data = data;
const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const x = c.getContext('2d');
let t = 0; const pics = ['board', 'damping'].map((n) => Object.assign(new Image(), { src: '/img/' + n + '.jpg' }));
function draw() {
  if (window.scene) return window.scene(x); // tools/reel.js films its own lecture
  t += 0.1; const s = t % 60;
  const pic = pics[s < 30 ? 0 : 1]; if (pic.complete) x.drawImage(pic, 0, 0, 1280, 720);
  if (s < 30 && !location.search.includes('shot')) { x.fillStyle = '#35425a'; x.beginPath(); x.ellipse(760 + 330 * Math.sin(t * 0.9), 560, 100, 300, 0, 0, 7); x.fill(); }
  document.getElementById('phase').textContent = s.toFixed(1);
}
setInterval(draw, 100); draw();
const v = document.querySelector('video'); v.srcObject = c.captureStream(10); v.play();
document.getElementById('bg').src = '/bg'; document.getElementById('panel').src = '/ext/panel.html';
</script><script src="/ext/detect.js"></script><script src="/ext/content.js"></script>`;
http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  const send = (type, body) => res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  if (p === '/watch') return send('text/html', page);
  if (/^\/img\/[\w-]+\.jpg$/.test(p)) return send('image/jpeg', read('site' + p));
  if (p === '/bg') return send('text/html', '<script>window.chrome=parent.stubs.bg</script><script src="/ext/background.js"></script>');
  if (p === '/ext/panel.html') return send('text/html', String(read('extension/panel.html')).replace('<head>', '<head><script>window.chrome=parent.stubs.panel</script>'));
  if (p === '/ext/config.js' && process.env.API_URL) return send('text/javascript', `globalThis.STILLNOTES={API_URL:'${process.env.API_URL}',SITE_URL:'${process.env.API_URL}'}`);
  if (/^\/ext\/[\w.]+$/.test(p) && fs.existsSync(path.join(root, 'extension', p.slice(5)))) return send(p.endsWith('.css') ? 'text/css' : 'text/javascript', read('extension/' + p.slice(5)));
  res.writeHead(404).end();
}).listen(process.env.PORT || 8790);
