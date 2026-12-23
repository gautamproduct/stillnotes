// node test/e2e-modes.js: default, theater and fullscreen views, a live stream with chat, and a crowded browser with
// another extension that changes the player. Needs CHROME as in e2e-youtube.js. LIVE=<id,id> picks streams to try.
const fs = require('fs'), os = require('os'), path = require('path'), { launch, sleep, check, done } = require('./cdp');
const ext = path.join(__dirname, '../extension'), VIDEO = process.env.VIDEO || 'zjkBMFhNj_g', V = "document.querySelector('#movie_player video')";
const which = process.argv[2] || 'views', port = { views: 9371, live: 9372, crowded: 9373 }[which];
// Stand-in for the usual YouTube add-ons: own player button, second playing video, dark filter, speed, overlay, swallowed keys.
const rival = fs.mkdtempSync(path.join(os.tmpdir(), 'rival-'));
fs.writeFileSync(rival + '/manifest.json', JSON.stringify({ manifest_version: 3, name: 'Rival', version: '1', content_scripts: [{ matches: ['https://www.youtube.com/*'], js: ['r.js'], run_at: 'document_start' }] }));
fs.writeFileSync(rival + '/r.js', `
  addEventListener('keydown', (e) => { if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); }, true);
  setInterval(() => {
    const bar = document.querySelector('.ytp-right-controls'), v = document.querySelector('#movie_player video');
    if (bar && !bar.querySelector('.rival')) { const b = document.createElement('button'); b.className = 'ytp-button rival'; b.textContent = 'R'; bar.prepend(b); }
    if (v) { v.playbackRate = 1.5; v.style.filter = 'invert(1) hue-rotate(180deg)'; }
    if (v && !document.getElementById('decoy')) {
      const c = document.createElement('canvas'); c.width = 320; c.height = 180; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = '#f0f'; x.fillRect(0, 0, 320, 180); }, 100);
      const d = document.createElement('video'); d.id = 'decoy'; d.muted = true; d.srcObject = c.captureStream(10); document.body.prepend(d); d.play();
      const o = document.createElement('div'); o.style.cssText = 'position:absolute;inset:0;z-index:50;pointer-events:none;background:rgba(255,0,0,.3)'; document.getElementById('movie_player').append(o);
    }
  }, 700);`);

(async () => {
  const exts = which === 'crowded' ? `${rival},${ext}` : ext;
  const b = await launch(port, [`--load-extension=${exts}`, `--disable-extensions-except=${exts}`]);
  try {
    let sw;
    for (let i = 0; i < 40 && !sw; i++) { for (const t of (await b.list()).filter((t) => t.type === 'service_worker')) { const s = await b.attach(t); if (String(await s.ev('chrome.runtime.getManifest().name').catch(() => '')).startsWith('Stillnotes')) sw = s; } await sleep(250); }
    const page = await b.attach((await b.list()).find((t) => t.type === 'page'));
    const store = () => sw.ev('chrome.storage.local.get(null)'), frames = async (id) => (await store())['v:' + id]?.frames || [];
    const auto = (on) => sw.ev(`chrome.storage.local.set({ auto: ${on} })`);
    const load = async (id) => {
      await page.goto('https://www.youtube.com/watch?v=' + id);
      const ok = await page.until(`location.search.includes('${id}') && ${V}?.videoWidth > 0`, 30000);
      await page.ev(`${V}?.play().catch(() => {}); 1`); await page.until("!document.querySelector('.ad-showing')", 45000);
      return ok && await page.until("!!document.querySelector('.stillnotes-btn')", 15000);
    };
    // A real mouse click, so a button that is covered or off screen fails.
    const click = async (sel) => {
      const p = JSON.parse(await page.ev(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return JSON.stringify([r.x + r.width / 2, r.y + r.height / 2]); })()`));
      await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p[0], y: p[1] }); await sleep(400);
      for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, x: p[0], y: p[1], button: 'left', clickCount: 1 });
    };
    const toast = "(() => { const t = document.getElementById('stillnotes-toast'); return t && !t.hidden && (!document.fullscreenElement || document.fullscreenElement.contains(t)) ? t.textContent : ''; })()";
    const press = async (name, id) => { const n = (await frames(id)).length; await click('.stillnotes-btn'); const said = await page.until(toast, 2500); await sleep(500); check(`${name}: camera button saves a frame and says so`, (await frames(id)).length === n + 1 && said === 'Frame captured', `toast "${said}"`); };

    if (which === 'views') {
      if (!check('video opens', await load(VIDEO))) return;
      for (const view of ['default', 'theater', 'fullscreen']) {
        if (view === 'theater') await click('.ytp-size-button');
        if (view === 'fullscreen') { await page.send('Page.bringToFront'); await page.send('Runtime.evaluate', { expression: "document.querySelector('.ytp-fullscreen-button').click()", userGesture: true }); }
        await sleep(1500);
        const state = await page.ev("document.fullscreenElement ? 'fullscreen' : document.querySelector('ytd-watch-flexy')?.hasAttribute('theater') ? 'theater' : 'default'");
        check(`${view}: view is on`, state === view, state);
        await press(view, VIDEO);
        const n = (await frames(VIDEO)).filter((f) => f.auto).length;
        await sw.ev("chrome.storage.local.get(null).then((s) => { const k = Object.keys(s).filter((k) => k.startsWith('v:')); return chrome.storage.local.remove(k); })");
        await sw.ev(`chrome.tabs.query({url:'https://www.youtube.com/*'}).then((t) => chrome.tabs.sendMessage(t[0].id, { type: 'seek', time: 1 }))`);
        await auto(false); await sleep(300); await auto(true); await sleep(11000); await auto(false);
        check(`${view}: auto-capture works`, (await frames(VIDEO)).some((f) => f.auto));
      }
    } else if (which === 'crowded') {
      if (!check('video opens with both extensions', await load(VIDEO))) return;
      await sleep(2500);
      check('both player buttons are present', await page.ev("!!document.querySelector('.rival') && !!document.querySelector('.stillnotes-btn')"));
      check('the other extension\'s video is playing too', await page.ev("document.getElementById('decoy').videoWidth > 0 && !document.getElementById('decoy').paused"));
      await press('crowded', VIDEO);
      const s = await store(), id = s['v:' + VIDEO]?.frames[0]?.id;
      const [w, pink] = await page.ev(`(async () => { const im = new Image(); im.src = ${JSON.stringify(s['i:' + id] || '')}; await im.decode(); const c = new OffscreenCanvas(64, 36), x = c.getContext('2d'); x.drawImage(im, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 60 && d[i + 2] > 200) n++; return [im.width, n]; })()`);
      check('the lecture is saved, not the other video', w > 400 && pink < 200, `${w}px wide`);
      await sw.ev('chrome.storage.local.set({ ctrlS: true })'); await sleep(1500);
      const n = (await frames(VIDEO)).length;
      await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 's', code: 'KeyS', modifiers: 2, windowsVirtualKeyCode: 83 }); await sleep(1500);
      check('Ctrl+S still captures', (await frames(VIDEO)).length === n + 1);
      await page.ev(`${V}.currentTime = 1; 1`); await auto(true); await sleep(14000); await auto(false);
      check('auto-capture works at the other extension\'s 1.5x speed', (await frames(VIDEO)).some((f) => f.auto));
    } else {
      let id;
      for (const c of (process.env.LIVE || '').split(',')) if (await load(c) && await page.ev(`${V}.duration === Infinity || !!document.querySelector('.ytp-live')`)) { id = c; if (await page.until("!!document.querySelector('ytd-live-chat-frame iframe, #chatframe')", 6000)) break; }
      if (!check('a live stream is playing', id, id)) return;
      const chat = await page.ev("(() => { const f = document.querySelector('#chatframe'); return f ? Math.round(f.getBoundingClientRect().width) + 'x' + Math.round(f.getBoundingClientRect().height) : ''; })()");
      check('live chat is open beside it', chat, chat);
      await press('live', id);
      const [f] = await frames(id), s = await store();
      const clock = await page.ev(`JSON.stringify({ element: ${V}.currentTime, player: document.getElementById('movie_player').getCurrentTime(), duration: ${V}.duration, shown: document.querySelector('.ytp-time-current')?.textContent, seekable: ${V}.seekable.length ? [${V}.seekable.start(0), ${V}.seekable.end(0)] : [] })`);
      console.log('INFO  live clock', clock, 'saved', f?.time);
      const size = await page.ev(`(async () => { const im = new Image(); im.src = ${JSON.stringify(s['i:' + f?.id] || '')}; await im.decode(); return [im.width / im.height, ${V}.videoWidth / ${V}.videoHeight]; })()`);
      check('only the video picture is saved, no chat', Math.abs(size[0] - size[1]) < 0.02, size.map((x) => x.toFixed(2)).join(' vs '));
      if (process.env.OUT && f) fs.writeFileSync(path.join(process.env.OUT, 'live.jpg'), Buffer.from(s['i:' + f.id].split(',')[1], 'base64'));
      const real = JSON.parse(clock).player;
      check('the timestamp is the stream\'s own time', Math.abs(real - f.time) < 8, `${f.time.toFixed(0)} vs ${real.toFixed(0)}`);
      await sleep(12000);
      await sw.ev(`chrome.tabs.query({url:'https://www.youtube.com/*'}).then((t) => chrome.tabs.sendMessage(t[0].id, { type: 'seek', time: ${f.time} }))`); await sleep(3000);
      const now = "document.getElementById('movie_player').getCurrentTime()";
      const back = await page.ev(now);
      check('clicking the timestamp goes back in the stream', Math.abs(back - f.time) < 6, `${f.time.toFixed(0)} -> ${back.toFixed(0)}`);
      await auto(true); await sleep(20000); await auto(false);
      const made = (await frames(id)).filter((x) => x.auto).length;
      check('auto-capture runs on live without flooding', made <= 6, made + ' saved in 20 s');
    }
    check('no errors from the extension', !sw.errors.length && !page.warnings.some((w) => /Stillnotes/.test(w)), sw.errors.join(' | '));
  } finally { b.close(); done(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); process.exit(1); });
