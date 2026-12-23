// node tools/store-shots.js: takes 1280x800 store screenshots of the real panel beside the test lecture.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
process.env.PORT = 8793;
require('../test/harness.js');
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--remote-debugging-port=9333',
  '--user-data-dir=' + fs.mkdtempSync(path.join(os.tmpdir(), 'shots-')), '--window-size=1280,800', '--hide-scrollbars', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  let target;
  for (let i = 0; i < 40 && !target; i++) { await sleep(250); target = await fetch('http://127.0.0.1:9333/json/list').then((r) => r.json()).then((l) => l.find((t) => t.type === 'page'), () => null); }
  const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
  let id = 0;
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = (expression) => cdp('Runtime.evaluate', { expression, awaitPromise: true });
  const shot = async (n) => fs.writeFileSync(path.join(__dirname, `../store/screenshot-${n}.png`), Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  const note = (i, text, label) => run(`(() => { const c = document.getElementById('panel').contentDocument.querySelectorAll('.card')[${i}]; const t = c.querySelector('textarea'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); const s = c.querySelector('.meta select'); s.value = '${label}'; s.dispatchEvent(new Event('change')); })()`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: 'http://localhost:8793/watch?v=test123&shot=1' });
  await sleep(2500);
  await run(`document.getElementById('panel').contentDocument.getElementById('auto').click()`);
  await sleep(15000);
  await note(0, 'Small pushes at the right rhythm add up. Like pushing a swing.', 'test');
  await sleep(1200);
  await shot(1);
  await sleep(18000);
  await note(1, 'Dampers turn the motion into heat.', 'key');
  await sleep(1000);
  await run(`document.getElementById('panel').contentDocument.querySelector('#export summary').click()`);
  await sleep(500);
  await shot(2);
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => { chrome.kill(); setTimeout(() => process.exit(), 300); });
