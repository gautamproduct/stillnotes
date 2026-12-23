// node tools/film.js [wide|tall]: films Stillnotes in its real side panel on a real YouTube lecture, for the website.
// The lecture must allow reuse: this one is Creative Commons Attribution, so the page credits it. Nothing in the
// panel or on YouTube is mocked. Only the pointer, captions and end card are added. Waiting is cut. Needs CHROME and ffmpeg.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { launch, sleep } = require('../test/cdp');
const root = path.join(__dirname, '..'), ext = path.join(root, 'extension'), tall = process.argv[2] === 'tall';
const VIDEO = 'd5ueIM3of5s', V = "document.querySelector('#movie_player video')", K = 1.5;
const page = {}, side = {}, player = {}; // the page and the panel keep the sizes Chrome gives them
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'film-')), now = () => Date.now() / 1000, t0 = now(), log = (...a) => console.log((now() - t0).toFixed(0) + 's', ...a);
const START = 145; // seconds into the lecture. One short play, about 40 s, covers this slide and the next.
const NOTES = [['Longitudinal fissure splits left and right.', 'key'], ['Lobes: frontal, parietal, temporal, occipital.', 'test']];

(async () => {
  const b = await launch(tall ? 9442 : 9441, [`--load-extension=${ext}`, `--disable-extensions-except=${ext}`, '--hide-scrollbars', `--window-size=1306,${tall ? 591 : 855}`]);
  setTimeout(() => { console.log('gave up'); b.close(); process.exit(1); }, 240000).unref();
  try {
    let sw, id;
    for (let i = 0; i < 40 && !sw; i++) { for (const t of (await b.list()).filter((t) => t.type === 'service_worker')) { const s = await b.attach(t); if (String(await s.ev('chrome.runtime.getManifest().name').catch(() => '')).startsWith('Stillnotes')) { sw = s; id = new URL(t.url).host; } } await sleep(200); }
    const target = (await b.list()).find((t) => t.type === 'page'), yt = await b.attach(target);
    await yt.goto('https://www.youtube.com/watch?v=' + VIDEO + '&t=' + START + 's');
    if (!await yt.until(`${V}?.videoWidth > 0`, 25000)) throw new Error('YouTube did not load the video');
    await yt.ev(`${V}.play().catch(() => {}); 1`); await yt.until("!document.querySelector('.ad-showing')", 40000);

    // Open the docked panel. Chrome wants a user gesture, which a message from the page can carry.
    const worlds = [], ws0 = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => (ws0.onopen = r));
    ws0.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method === 'Runtime.executionContextCreated') worlds.push(d.params.context); };
    ws0.send(JSON.stringify({ id: 1, method: 'Runtime.enable' })); await sleep(500);
    await sw.ev("chrome.runtime.onMessage.addListener((m, x) => { if (m === 'film') chrome.sidePanel.open({ tabId: x.tab.id }); }); 1");
    await yt.send('Runtime.evaluate', { expression: "chrome.runtime.sendMessage('film'); 1", contextId: worlds.find((c) => c.origin.includes(id)).id, userGesture: true });
    let pt; for (let i = 0; i < 20 && !pt; i++) { await sleep(200); pt = (await b.list()).find((t) => t.url.includes(id + '/panel.html')); }
    log('panel open'); const panel = await b.attach(pt);
    for (const t of [yt, panel]) {
      await t.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: K, mobile: false });
      await t.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    }

    // Notes the moment each new slide appears, so the wait before it can be cut.
    if (!await yt.until(`${V}.readyState >= 3 && ${V}.currentTime > ${START}`, 25000)) throw new Error('the lecture did not start');
    await yt.ev(`(() => { const v = ${V}, x = new OffscreenCanvas(64, 48).getContext('2d', { willReadFrequently: true }), grab = () => { x.drawImage(v, 0, 0, 64, 48); return x.getImageData(0, 0, 64, 48).data; };
      let a = grab(); window.changes = []; setInterval(() => { const z = grab(); let n = 0; for (let i = 0; i < z.length; i += 4) if (Math.abs(z[i] - a[i]) > 30) n++; if (n > 90) { changes.push(Date.now() / 1000); a = z; } }, 80); })()`);
    log('lecture playing');
    await yt.ev('scrollTo(0, 0); 1'); await sleep(1500); // YouTube resizes the player once the panel has slid in
    [side.w, side.h] = await panel.ev('[innerWidth, innerHeight]'); [page.w, page.h] = await yt.ev('[innerWidth, innerHeight]');
    Object.assign(player, await yt.ev("(() => { const r = document.getElementById('movie_player').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()"));
    if (tall && player.w > player.h * 16 / 9) { const w = player.h * 16 / 9; player.x += (player.w - w) / 2; player.w = w; } // less black at the sides
    log('page', page, 'panel', side, 'player', player);

    const offset = { [yt.name = 'yt']: [0, 0], [panel.name = 'panel']: [page.w, 0] };
    for (const t of [yt, panel]) await t.ev(`(() => {
      const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
      s.setAttribute('viewBox', '0 0 24 24'); s.id = 'film-pointer'; s.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;width:26px;pointer-events:none;transition:transform .5s cubic-bezier(.4,0,.2,1);filter:drop-shadow(0 1px 2px #0006)';
      p.setAttribute('d', 'M4 2l15 11.5-7 .9 4 7.2-2.9 1.5-3.9-7.3L4 20z'); p.setAttribute('fill', '#11131c'); p.setAttribute('stroke', '#fff'); p.setAttribute('stroke-width', '1.4'); s.append(p); document.documentElement.append(s); })()`);
    const move = async (x, y) => { await Promise.all([yt, panel].map((t) => t.ev(`document.getElementById('film-pointer').style.transform = 'translate(${x - offset[t.name][0]}px,${y - offset[t.name][1]}px)'; 1`))); await sleep(560); };
    const spot = (sel) => panel.ev(`(() => { const r = ${sel}.getBoundingClientRect(); return [r.x + Math.min(r.width / 2, 110), r.y + r.height / 2]; })()`);
    const click = async (sel) => { const [x, y] = await spot(sel); await move(page.w + x, y); for (const type of ['mousePressed', 'mouseReleased']) await panel.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); };
    const card = (i) => `document.querySelectorAll('.card')[${i}]`;
    const write = async (i, text, label) => {
      await panel.ev(`${card(i)}.scrollIntoView({ block: 'center', behavior: 'smooth' }); 1`); await sleep(500);
      await click(card(i) + ".querySelector('textarea')");
      for (const ch of text) { await panel.send('Input.insertText', { text: ch }); await sleep(32); }
      const sel = card(i) + ".querySelector('.meta select')", [x, y] = await spot(sel); await move(page.w + x, y);
      await panel.ev(`(() => { const s = ${sel}; s.value = '${label}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    };
    await panel.ev("window.pdfs = []; const make = URL.createObjectURL; URL.createObjectURL = (x) => { pdfs.push(x); return make.call(URL, x); }; 1");
    await panel.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: work }).catch(() => {});

    // --- film both views at once ---
    const cast = async (t, name) => {
      const ws = new WebSocket(t.webSocketDebuggerUrl), frames = []; await new Promise((r) => (ws.onopen = r)); let n = 0;
      const send = (method, params = {}) => ws.send(JSON.stringify({ id: ++n, method, params }));
      ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.method !== 'Page.screencastFrame') return; const f = path.join(work, name + String(frames.length).padStart(5, '0') + '.jpg'); fs.writeFileSync(f, Buffer.from(d.params.data, 'base64')); frames.push([f, d.params.metadata.timestamp]); send('Page.screencastFrameAck', { sessionId: d.params.sessionId }); };
      send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 2000, maxHeight: 2000 });
      return { frames, stop: () => send('Page.stopScreencast') };
    };
    const says = [], cuts = [], say = (n, text) => says.push({ n, text, at: now() });
    const nextSlide = async (n, text) => {
      const from = now(); if (!await yt.until(`changes.length >= ${n}`, 80000)) throw new Error('no new slide, lecture at ' + await yt.ev(`${V}.currentTime + ' ready ' + ${V}.readyState`));
      const at = (await yt.ev('changes'))[n - 1]; log('slide', n + 1);
      if (at - 1.4 > from) cuts.push([from, at - 1.4]);
      says.push({ n: 1, text, at: Math.max(from, at - 1.4) });
    };
    const cards = (n) => panel.until(`document.querySelectorAll('.card').length >= ${n}`, 20000);
    await move(560, 330); await yt.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 890, y: 700 }); await sleep(300);
    const A = await cast(target, 'a'), B = await cast(pt, 'b'); await sleep(700);
    const start = now(); say(1, 'Play a lecture on YouTube.'); await sleep(1700);
    say(1, 'Turn on Auto. Slides save themselves.'); await click("document.getElementById('auto')");
    if (!await cards(1)) throw new Error('first slide was not saved'); await sleep(900);
    say(2, 'Type a note under the slide.'); await write(0, ...NOTES[0]); await sleep(600);
    await nextSlide(1, 'New slide? Saved by itself.');
    if (!await cards(2)) throw new Error('second slide was not saved'); await sleep(900);
    say(2, 'Label what’s on the test.'); await write(1, ...NOTES[1]); await sleep(500);
    say(3, 'Export everything as one PDF.'); await click("document.querySelector('#export summary')"); await sleep(600);
    await click("document.querySelector('[data-kind=pdf]')");
    if (!await panel.until('pdfs.length', 15000)) throw new Error('no PDF'); await sleep(900);
    const end = now(); A.stop(); B.stop(); await sleep(300);
    const saved = (await sw.ev('chrome.storage.local.get(null)'))['v:' + VIDEO].frames;
    console.log('saved', saved.map((f) => f.time.toFixed(1)).join(', '));

    // --- captions and the end card, made from the PDF that was just exported ---
    const pdf = Buffer.from(await panel.ev("(async () => { const a = new Uint8Array(await pdfs[0].arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); })()"), 'base64'), pages = [];
    for (let i = 0; (i = pdf.indexOf('/DCTDecode', i)) > 0;) { const a = pdf.indexOf('stream', i) + 7, z = pdf.indexOf('endstream', a); pages.push(pdf.subarray(pdf.indexOf(Buffer.from([0xff, 0xd8]), a - 1), z)); i = z; }
    const art = await b.open('about:blank'), shot = async (html, w, h, file) => {
      await art.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: K, mobile: false });
      await art.ev(`(async () => { document.documentElement.innerHTML = ${JSON.stringify('<body style="margin:0;font-family:system-ui;color:#11131c;letter-spacing:-.025em">' + html)}; await Promise.all([...document.images].map((i) => i.decode())); })()`);
      fs.writeFileSync(file, Buffer.from((await art.send('Page.captureScreenshot')).data, 'base64'));
    };
    const viewH = tall ? Math.round(540 * player.h / player.w / 2) * 2 : page.h, OW = tall ? 540 : page.w + side.w, OH = tall ? viewH + 66 + Math.round(540 * side.h / side.w / 2) * 2 : Math.max(page.h, side.h), cw = tall ? 540 : page.w, ch = tall ? 66 : 84;
    for (const [i, s] of says.entries()) await shot(`<div style="box-sizing:border-box;height:${ch}px;background:#fff;border-top:1px solid #dfe2ec;display:flex;align-items:center;gap:14px;padding:0 20px;font-weight:650;font-size:${tall ? 23 : 32}px"><b style="flex:none;width:1.7em;height:1.7em;border-radius:50%;background:#2f4bff;color:#fff;display:grid;place-items:center;font-size:.8em">${s.n}</b>${s.text}</div>`, cw, ch, path.join(work, `say${i}.png`));
    const pics = pages.slice(0, tall ? 1 : 3).map((p) => `<img style="width:${tall ? 440 : 372}px;height:max-content;box-shadow:0 1px 3px #11131c30,0 20px 50px -14px #1b286470" src="data:image/jpeg;base64,${p.toString('base64')}">`).join('');
    await shot(`<div style="height:${OH}px;overflow:hidden;background:#eef1fb;text-align:center"><h2 style="margin:0;padding:36px 0 34px;font-size:${tall ? 30 : 40}px;letter-spacing:-.03em">Your notes, as one PDF.</h2><div style="display:flex;justify-content:center;gap:26px">${pics}</div></div>`, OW, OH, path.join(work, 'end.png'));

    // --- edit ---
    const list = (f, name) => { const from = f.findLastIndex((x) => x[1] <= start), use = f.slice(Math.max(0, from)); use[0] = [use[0][0], start]; const p = path.join(work, name); fs.writeFileSync(p, use.map(([x, t], i) => `file '${x}'\nduration ${Math.max(0.001, (use[i + 1]?.[1] ?? end) - t).toFixed(4)}`).join('\n') + `\nfile '${use.at(-1)[0]}'\n`); return p; };
    const px = (n) => Math.round(n * K / 2) * 2, len = end - start, T = (t) => (t - start).toFixed(3);
    const inputs = ['-f', 'concat', '-safe', '0', '-i', list(A.frames, 'a.txt'), '-f', 'concat', '-safe', '0', '-i', list(B.frames, 'b.txt')];
    says.forEach((s, i) => inputs.push('-loop', '1', '-t', String(len), '-i', path.join(work, `say${i}.png`)));
    inputs.push('-loop', '1', '-t', '4.2', '-i', path.join(work, 'end.png'));
    let g = `color=white:s=${px(OW)}x${px(OH)}:r=24:d=${len.toFixed(3)}[bg];[0:v]fps=24,scale=${px(page.w)}:${px(page.h)},setsar=1${tall ? `,crop=${px(player.w)}:${px(player.h)}:${px(player.x)}:${px(player.y)},scale=${px(540)}:${px(viewH)}:flags=lanczos` : ''}[a];[1:v]fps=24,scale=${tall ? `${px(540)}:-2` : `${px(side.w)}:${px(side.h)}`}:flags=lanczos,setsar=1[b];[bg][a]overlay=0:0:eof_action=repeat[x];[x][b]overlay=${tall ? 0 : px(page.w)}:${tall ? px(viewH + ch) : 0}:eof_action=repeat${tall ? '' : `,drawbox=x=${px(page.w)}:y=0:w=2:h=${px(OH)}:color=0xdfe2ec:t=fill`}[c0];`;
    says.forEach((s, i) => { g += `[c${i}][${i + 2}:v]overlay=0:${tall ? px(viewH) : px(OH - ch)}:enable='between(t,${T(s.at)},${T(says[i + 1]?.at ?? end + 1)})'[c${i + 1}];`; });
    g += `[c${says.length}]select='not(${cuts.map(([p, q]) => `between(t,${T(p)},${T(q)})`).join('+')})',setpts=N/24/TB,fps=24,format=yuv420p,settb=1/24[m];[${says.length + 2}:v]fps=24,scale=${px(OW)}:${px(OH)},setsar=1,format=yuv420p,settb=1/24[e];`;
    const kept = len - cuts.reduce((n, [p, q]) => n + q - p, 0);
    g += `[m][e]xfade=transition=fade:duration=0.4:offset=${(kept - 0.6).toFixed(2)},scale=${tall ? 720 : 1600}:-2:flags=lanczos[v]`;
    const name = tall ? 'demo-phone' : 'demo', file = path.join(root, 'site/img', name + '.mp4');
    const args = ['-nostdin', '-y', '-loglevel', 'error', ...inputs, '-filter_complex', g, '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-movflags', '+faststart', '-an', file];
    fs.writeFileSync(path.join(work, 'edit.json'), JSON.stringify(args)); log('editing in', work);
    execFileSync('ffmpeg', args, { stdio: ['ignore', 'inherit', 'inherit'], timeout: 60000 });
    if (!tall) fs.writeFileSync(path.join(root, 'site/img/pdf-page.jpg'), pages[1]);
    console.log(name, OW + 'x' + OH, A.frames.length, '+', B.frames.length, 'frames', (kept + 3.6).toFixed(1) + ' s', (fs.statSync(file).size / 1e6).toFixed(2) + ' MB', 'panel errors:', panel.errors.join('|') || 'none');
    if (process.env.OUT) execFileSync('ffmpeg', ['-nostdin', '-y', '-loglevel', 'error', '-i', file, '-vf', `fps=1/2.4,scale=${tall ? 270 : 640}:-2,tile=${tall ? '6x2' : '3x4'}`, '-frames:v', '1', path.join(process.env.OUT, name + '-sheet.jpg')]);
  } finally { b.close(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); setTimeout(() => process.exit(1), 400); });
