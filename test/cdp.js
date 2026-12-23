// Minimal Chrome driver for the end-to-end tests. No packages: talks to Chrome's debugging port.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = '') => { results.push(!!ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  [' + String(detail).slice(0, 220) + ']' : ''}`); return !!ok; };
const done = () => { const bad = results.filter((r) => !r).length; console.log(`\n${results.length - bad} passed, ${bad} failed`); process.exitCode = bad ? 1 : 0; };

async function launch(port, extra = []) {
  const args = [`--remote-debugging-port=${port}`, '--user-data-dir=' + fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-')), '--window-size=1280,800',
    '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--mute-audio', ...extra, 'about:blank'];
  if (!process.env.HEADED) args.unshift('--headless=new');
  const proc = spawn(CHROME, args, { stdio: 'ignore' }), base = `http://127.0.0.1:${port}`;
  const list = () => fetch(base + '/json/list').then((r) => r.json(), () => []);
  for (let i = 0; i < 80 && !(await list()).length; i++) await sleep(250);
  async function attach(target) {
    const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map(), errors = [], warnings = [];
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0;
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id) waiting.get(d.id)?.(d);
      else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'warning') warnings.push(d.params.args.map((a) => a.value || a.description).join(' '));
      else if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value || a.description).join(' '));
    };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, (d) => (d.error ? no(new Error(method + ': ' + d.error.message)) : ok(d.result))); ws.send(JSON.stringify({ id, method, params })); });
    await send('Runtime.enable');
    const ev = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const until = async (expression, ms = 15000) => { for (const end = Date.now() + ms; ;) { const v = await ev(expression).catch(() => null); if (v || Date.now() > end) return v || null; await sleep(300); } };
    return { send, ev, until, errors, warnings, goto: (url) => send('Page.navigate', { url }) };
  }
  const open = async (url) => attach(await fetch(`${base}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' }).then((r) => r.json()));
  return { list, attach, open, close: () => proc.kill() };
}
module.exports = { launch, sleep, check, done };
