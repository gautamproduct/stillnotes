// node tools/reel.js [wide|tall]: films the real panel and the real PDF export for the website, in real time.
// Everything in the panel is the shipped extension. The lecture is the site's own artwork, played in test/harness.js. Needs ffmpeg.
const fs = require('fs'), os = require('os'), path = require('path'), { spawn, execFileSync } = require('child_process');
const { launch, sleep } = require('../test/cdp');
const root = path.join(__dirname, '..'), tall = process.argv[2] === 'tall', port = tall ? 8796 : 8795;
const [W, H, DPR] = tall ? [540, 900, 1.5] : [1280, 720, 1.5];
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-'));
const person = fs.readFileSync(path.join(__dirname, 'scenes.html'), 'utf8').match(/if \(person\) \{\n([\s\S]*?)\n  \}/)[1];
const css = `
html,body{background:#fff!important;color:#11131c!important;overflow:hidden}body{display:block!important;height:${H}px}
video{width:100%!important;margin:0!important;border-radius:0!important;display:block}h1,#phase,.ytp-right-controls{display:none!important}
#player{position:absolute;overflow:hidden;background:#000;${tall ? 'left:0;top:0;width:540px;height:304px' : 'left:20px;top:20px;width:840px;height:472px;border-radius:12px'}}
#bar{position:absolute;inset:auto 0 0;padding:34px 16px 11px;background:linear-gradient(transparent,#000c);color:#fff;font:500 13px system-ui;display:flex;gap:14px;align-items:center}#bar u{position:absolute;left:14px;right:14px;top:24px;height:4px;border-radius:4px;background:#fff5}#bar u i{display:block;height:100%;border-radius:4px;background:#f03}#bar span{flex:1}
iframe#panel{position:absolute!important;${tall ? 'left:0;top:404px;width:540px;height:496px' : 'right:0;top:0;width:400px;height:720px;border-left:1px solid #dfe2ec!important'}}
#say{position:absolute;${tall ? 'left:18px;right:18px;top:304px;height:100px;font-size:25px' : 'left:24px;width:830px;top:512px;height:188px;font-size:38px'};display:flex;align-items:center;gap:${tall ? 14 : 22}px;font-family:system-ui;font-weight:650;letter-spacing:-.025em;line-height:1.15;transition:opacity .25s}
#say b{flex:none;width:1.75em;height:1.75em;border-radius:50%;background:#2f4bff;color:#fff;display:grid;place-items:center;font-size:.8em}
#cur{position:absolute;z-index:9;left:0;top:0;width:26px;transition:transform .55s cubic-bezier(.4,0,.2,1);filter:drop-shadow(0 1px 2px #0006)}#cur.hit{scale:.82}
#pdf{position:absolute;inset:0;z-index:8;background:#eef1fb;opacity:0;transition:opacity .4s;pointer-events:none;display:flex;justify-content:center;gap:${tall ? 0 : 26}px;padding-top:${tall ? 150 : 128}px}#pdf.on{opacity:1}
#pdf h2{position:absolute;top:${tall ? 40 : 36}px;left:0;right:0;text-align:center;font:650 ${tall ? 30 : 40}px system-ui;letter-spacing:-.03em;margin:0;padding:0 20px}
#pdf img{width:${tall ? 440 : 372}px;height:max-content;box-shadow:0 1px 3px #11131c30,0 20px 50px -14px #1b286470;translate:0 60px;transition:translate .7s cubic-bezier(.2,.8,.2,1)}#pdf.on img{translate:0 0}${tall ? '#pdf img+img{display:none}' : ''}`;

(async () => {
  const server = spawn(process.execPath, [path.join(root, 'test/harness.js')], { env: { PATH: process.env.PATH, PORT: port }, stdio: 'ignore' });
  await sleep(700);
  const b = await launch(tall ? 9397 : 9396, ['--hide-scrollbars']);
  try {
    const tab = await b.attach((await b.list()).find((t) => t.type === 'page')), P = "document.getElementById('panel').contentDocument";
    await tab.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: false });
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await tab.goto(`http://localhost:${port}/watch?v=test123&shot=1`);
    await tab.until(`${P}?.getElementById('auto') && document.querySelector('video').videoWidth > 0`);
    await tab.ev(`(async () => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: ${JSON.stringify(css)} }));
      const v = document.querySelector('video'), add = (id, html, to = document.body) => { const n = document.createElement('div'); n.id = id; n.innerHTML = html; to.append(n); return n; };
      const player = add('player', ''); player.append(v); v.play();
      add('bar', '<u><i></i></u><span></span>', player); add('say', ''); add('pdf', '');
      add('cur', '<svg viewBox="0 0 24 24"><path d="M4 2l15 11.5-7 .9 4 7.2-2.9 1.5-3.9-7.3L4 20z" fill="#11131c" stroke="#fff" stroke-width="1.4"/></svg>');
      const load = async (n) => { const i = new Image(); i.src = '/img/' + n + '.jpg'; await i.decode(); return i; };
      const pics = await Promise.all(['hall', 'board', 'damping'].map(load));
      const pc = document.createElement('canvas'); pc.width = 1280; pc.height = 720; new Function('x', ${JSON.stringify(person)})(pc.getContext('2d'));
      const from = [128, 341, 557]; let since = performance.now(); window.part = 0;
      window.go = (n) => { window.part = n; since = performance.now(); };
      const clock = () => from[window.part] + (performance.now() - since) / 1000, mm = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
      Object.defineProperty(v, 'currentTime', { get: clock, set() {} });
      window.scene = (x) => {
        const s = (performance.now() - since) / 1000; x.drawImage(pics[window.part], 0, 0, 1280, 720);
        if (window.part === 1) { // stands and writes, walks left across the board, then out of shot on the right
          const e = (a) => a * a * (3 - 2 * a), k = (a, z) => e(Math.min(1, Math.max(0, (s - a) / (z - a))));
          const off = -560 * k(2, 5) + 1250 * k(6, 9.5), walk = (s > 2 && s < 5) || s > 6;
          x.save(); x.filter = 'brightness(.86)'; x.drawImage(pc, off + 3 * Math.sin(s * 5), walk ? 5 * Math.abs(Math.sin(s * 6)) : 2 * Math.sin(s * 2)); x.restore();
        }
        document.querySelector('#bar span').textContent = mm(clock()) + ' / 11:42'; document.querySelector('#bar u i').style.width = clock() / 7.02 + '%';
      };
      window.say = (n, t) => { const s = document.getElementById('say'); s.style.opacity = 0; setTimeout(() => { s.innerHTML = '<b>' + n + '</b><span>' + t + '</span>'; s.style.opacity = 1; }, 250); };
      window.move = (x, y) => (document.getElementById('cur').style.transform = 'translate(' + x + 'px,' + y + 'px)');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)), d = ${P}, f = document.getElementById('panel').getBoundingClientRect();
      window.point = async (n) => { const r = n.getBoundingClientRect(); move(f.x + Math.min(r.x + r.width * .6, r.x + 120), f.y + r.y + r.height * .55); await wait(620); };
      window.press = async (n) => { await point(n); const c = document.getElementById('cur'); c.classList.add('hit'); await wait(130); c.classList.remove('hit'); n.click(); };
      window.write = async (i, text, label) => {
        const card = d.querySelectorAll('.card')[i]; card.scrollIntoView({ block: 'center', behavior: 'smooth' }); await wait(450);
        const t = card.querySelector('textarea'); await point(t); t.focus();
        for (const ch of text) { t.value += ch; t.dispatchEvent(new Event('input', { bubbles: true })); await wait(34); }
        const s = card.querySelector('.meta select'); await point(s); s.value = label; s.dispatchEvent(new Event('change'));
      };
      const w = document.getElementById('panel').contentWindow; window.pdfs = []; const o = w.URL.createObjectURL; w.URL.createObjectURL = (x) => { pdfs.push(x); return o.call(w.URL, x); };
      move(${tall ? '270,250' : '520,330'}); go(0);
    })()`);
    await sleep(400);

    // --- film ---
    const frames = [];
    const ws = new WebSocket((await b.list()).find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0; const cast = (method, params = {}) => ws.send(JSON.stringify({ id: ++id, method, params }));
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method !== 'Page.screencastFrame') return; const f = path.join(work, String(frames.length).padStart(5, '0') + '.jpg'); fs.writeFileSync(f, Buffer.from(d.params.data, 'base64')); frames.push([f, d.params.metadata.timestamp]); cast('Page.screencastFrameAck', { sessionId: d.params.sessionId }); };
    cast('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * DPR, maxHeight: H * DPR });
    const cards = (n) => tab.until(`${P}.querySelectorAll('.card').length >= ${n}`, 15000);
    await tab.ev("say(1, 'Play a lecture on YouTube.'); 1"); await sleep(1500);
    await tab.ev(`press(${P}.getElementById('auto'))`);
    await tab.ev("say(1, 'Each slide saves itself.'); go(0); 1");
    await cards(1); await sleep(700);
    await tab.ev("say(2, 'Type a note under it.'); 1");
    await tab.ev("write(0, 'Deck hangs from the cable, so it is free to swing.', 'key')");
    await sleep(500);
    await tab.ev("go(1); say(1, 'Lecturer in the way? Left out of your notes.'); 1");
    await cards(2); await sleep(9000);
    await tab.ev("write(1, 'Push at the right rhythm and it adds up.', 'test')");
    await sleep(500);
    await tab.ev("go(2); say(1, 'New board, new page.'); 1");
    await cards(3); await sleep(1300);
    await tab.ev("say(3, 'Export it all as one PDF.'); 1"); await sleep(500);
    await tab.ev(`press(${P}.querySelector('#export summary'))`); await sleep(700);
    await tab.ev(`press(${P}.querySelector('[data-kind=pdf]'))`);
    if (!await tab.until('pdfs.length', 15000)) throw new Error('no PDF');
    // The PDF's pages are JPEGs, so they can be lifted straight out of the exported file.
    const pdf = Buffer.from(await tab.ev("(async () => { const a = new Uint8Array(await pdfs[0].arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); })()"), 'base64');
    const pages = [];
    for (let i = 0; (i = pdf.indexOf('/DCTDecode', i)) > 0;) { const a = pdf.indexOf('stream', i) + 7, z = pdf.indexOf('endstream', a); const from = pdf.indexOf(Buffer.from([0xff, 0xd8]), a - 1); pages.push(pdf.subarray(from, z)); i = z; }
    console.log(pages.length, 'PDF pages');
    await tab.ev(`(async () => { const h = document.getElementById('pdf'); h.innerHTML = '<h2>Your notes, as one PDF.</h2>' + ${JSON.stringify(pages.map((p) => 'data:image/jpeg;base64,' + p.toString('base64')))}.map((s) => '<img src="' + s + '">').join(''); await Promise.all([...h.querySelectorAll('img')].map((i) => i.decode())); document.getElementById('cur').style.opacity = 0; h.classList.add('on'); })()`);
    await sleep(4200);
    cast('Page.stopScreencast'); await sleep(300);
    const end = frames.at(-1)[1] + 0.2, list = path.join(work, 'list.txt');
    fs.writeFileSync(list, frames.map(([f, t], i) => `file '${f}'\nduration ${((frames[i + 1]?.[1] ?? end) - t).toFixed(4)}`).join('\n') + `\nfile '${frames.at(-1)[0]}'\n`);
    const name = tall ? 'demo-phone' : 'demo', out = path.join(root, 'site/img', name + '.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-vf', `fps=24,scale=${tall ? 720 : 1600}:-2:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-movflags', '+faststart', '-an', out]);
    if (!tall) { fs.writeFileSync(path.join(root, 'site/img/pdf-page.jpg'), pages[1]); }
    console.log(name, frames.length, 'frames', (end - frames[0][1]).toFixed(1) + ' s', (fs.statSync(out).size / 1e6).toFixed(2) + ' MB', 'errors:', tab.errors.join('|') || 'none');
    if (process.env.OUT) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', out, '-vf', `fps=1/3,scale=${tall ? 270 : 640}:-2,tile=${tall ? '6x2' : '3x4'}`, '-frames:v', '1', path.join(process.env.OUT, name + '-sheet.jpg')]);
  } finally { b.close(); server.kill(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); process.exit(1); });
