// node test/e2e-youtube.js: the whole path a new user takes. Downloads the ZIP from the website's own button,
// unzips it, loads that copy into a throwaway browser profile and uses it on a real YouTube lecture.
// Needs Chrome for Testing or Chromium in CHROME (branded Chrome ignores --load-extension). Run `node build.js` first.
// SITE=<url> tests a deployed site instead of the local build. HEADED=1 shows the window. VIDEO=<id> picks the lecture.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync, spawn } = require('child_process');
const { launch, sleep, check, done } = require('./cdp');
const out = process.env.OUT || os.tmpdir(), VIDEO = process.env.VIDEO || 'zjkBMFhNj_g';
const save = (name, dataUrl) => fs.writeFileSync(path.join(out, name), Buffer.from(dataUrl.split(',').pop(), 'base64'));

(async () => {
  // --- website: click Download, get the ZIP, unzip it ---
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
  const local = !process.env.SITE && spawn(process.execPath, [path.join(__dirname, '../server/server.js')], { env: { PATH: process.env.PATH, PORT: 18811, DB_PATH: work + '/x.db' }, stdio: 'ignore' });
  const site = (process.env.SITE || 'http://localhost:18811').replace(/\/$/, '') + '/';
  for (let i = 0; local && i < 40 && !(await fetch(site).then((r) => r.ok, () => false)); i++) await sleep(250);
  const a = await launch(9340), web = await a.attach((await a.list()).find((t) => t.type === 'page'));
  await web.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: work });
  await web.goto(site);
  const cta = await web.until("document.readyState === 'complete' && document.querySelector('.hero a[download]')?.textContent.trim()");
  check('website shows a download button', cta, cta);
  await web.ev("document.querySelector('.hero a[download]').click(); 1");
  const zip = path.join(work, 'stillnotes.zip');
  for (let i = 0; i < 60 && !fs.existsSync(zip); i++) await sleep(250);
  const steps = await web.until("scrollY > 300 && document.getElementById('install').getBoundingClientRect().top < innerHeight && document.querySelectorAll('#install li').length", 6000);
  if (local) local.kill();
  a.close();
  if (!check('the button downloads stillnotes.zip', fs.existsSync(zip), fs.existsSync(zip) ? fs.statSync(zip).size + ' bytes' : 'no file')) return done();
  check('the page then shows the install steps', steps, steps + ' steps');
  execFileSync('unzip', ['-q', zip, '-d', work]);
  const ext = path.join(work, 'stillnotes'), src = path.join(__dirname, '../extension'), manifest = JSON.parse(fs.readFileSync(ext + '/manifest.json', 'utf8'));
  const same = fs.readdirSync(src, { recursive: true }).filter((f) => fs.statSync(path.join(src, f)).isFile() && !path.basename(f).startsWith('.'))
    .every((f) => fs.existsSync(path.join(ext, f)) && fs.readFileSync(path.join(ext, f)).equals(fs.readFileSync(path.join(src, f))));
  check('the ZIP unpacks to a loadable extension', manifest.manifest_version === 3 && fs.existsSync(ext + '/' + manifest.background.service_worker), 'version ' + manifest.version);
  if (local) check('the download is the current build', same);

  const b = await launch(9341, [`--load-extension=${ext}`, `--disable-extensions-except=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch']);
  try {
    let sw, id;
    for (let i = 0; i < 40 && !sw; i++) {
      for (const t of (await b.list()).filter((t) => t.type === 'service_worker' && t.url.startsWith('chrome-extension://'))) {
        const s = await b.attach(t);
        if (String(await s.ev('chrome.runtime.getManifest().name').catch(() => '')).startsWith('Stillnotes')) { sw = s; id = new URL(t.url).host; }
      }
      if (!sw) await sleep(250);
    }
    // Branded Chrome ignores --load-extension, so point CHROME at Chrome for Testing or Chromium.
    if (!check('extension loads in the browser', sw, sw ? 'version ' + await sw.ev('chrome.runtime.getManifest().version') : 'not loaded: set CHROME to Chrome for Testing')) return;
    const store = () => sw.ev('chrome.storage.local.get(null)');
    const frames = async (v) => (await store())['v:' + v]?.frames || [];
    const tell = (msg) => sw.ev(`chrome.tabs.query({url:'https://www.youtube.com/*'}).then((t) => chrome.tabs.sendMessage(t[0].id, ${JSON.stringify(msg)}))`);
    const page = await b.attach((await b.list()).find((t) => t.type === 'page'));
    const V = "document.querySelector('video')", toast = () => page.ev("document.getElementById('stillnotes-toast')?.textContent || ''");

    await page.goto(`https://www.youtube.com/watch?v=${VIDEO}`);
    const ready = await page.until(`location.host === 'www.youtube.com' && ${V}?.videoWidth > 0`, 30000);
    if (!check('YouTube video loads', ready, await page.ev("location.href + ' | ' + document.title + ' | ' + (document.body.innerText.match(/Sign in to confirm[^\\n]*/) || [''])[0]"))) return;
    await page.ev(`${V}.play().catch(() => {}); 1`);
    check('no ad, or the ad finished', await page.until("!document.querySelector('.ad-showing')", 70000));
    const t0 = await page.ev(`${V}.currentTime`); await sleep(2500);
    const t1 = await page.ev(`${V}.currentTime`);
    check('video plays', t1 > t0, `${t0} -> ${t1}`);
    check('camera button appears in the player', await page.until("!!document.querySelector('.stillnotes-btn')", 8000), await page.ev("[...document.querySelectorAll('[class*=ytp-right], [class*=controls]')].slice(0, 12).map((n) => n.className).join(' | ')"));

    // Auto-capture first, from the start of the lecture, where this talk shows slides.
    await sw.ev('chrome.storage.local.set({ auto: true })');
    await sleep(34000);
    await sw.ev('chrome.storage.local.set({ auto: false })');
    let s = await store(), f = s['v:' + VIDEO]?.frames || [];
    const autos = f.filter((x) => x.auto);
    if (autos[0]) save('yt-auto.jpg', s['i:' + autos[0].id]);
    check('auto-capture saves slides by itself', autos.length >= 1, `${autos.length} auto frames in 34 s, at ${autos.map((x) => Math.round(x.time) + 's').join(', ')}`);
    // The saved picture must match the video at that moment: no holes, no cut-off letters.
    if (autos[0]) {
      const back = await page.ev(`${V}.currentTime`);
      await tell({ type: 'seek', time: autos[0].time }); await sleep(1500);
      const off = await page.ev(`(async () => {
        const im = new Image(); im.src = ${JSON.stringify(s['i:' + autos[0].id])}; await im.decode();
        const px = (n) => { const c = new OffscreenCanvas(im.width, im.height), x = c.getContext('2d'); x.drawImage(n, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height).data; };
        const p = px(im), q = px(${V}); let n = 0;
        for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 120) n++;
        return 400 * n / p.length;
      })()`);
      check('the auto-captured picture matches the video', off < 1.5, off.toFixed(2) + '% of pixels differ');
      await tell({ type: 'seek', time: back }); await sleep(1000);
    }
    check('auto-capture does not flood', autos.length <= 6, autos.length);

    await page.ev("document.querySelector('.stillnotes-btn').click()"); await sleep(2500);
    const manual = async () => (await frames(VIDEO)).filter((x) => !x.auto);
    check('camera button captures a frame while playing', (await manual()).length === 1, `toast "${await toast()}"`);
    await page.ev(`${V}.pause()`); await sleep(800);
    await tell({ type: 'capture' }); await sleep(1200);
    await tell({ type: 'capture' }); await sleep(1200);
    const said = await toast();
    check('capturing the same paused moment twice saves it once', (await manual()).length === 2 && said === 'Already captured', `${(await manual()).length} manual frames, toast "${said}"`);
    s = await store(); f = s['v:' + VIDEO].frames;
    const img = s['i:' + (await manual())[0]?.id] || '';
    if (img) save('yt-manual.jpg', img);
    check('saved frame is a real picture', img.startsWith('data:image/jpeg') && img.length > 20000, img.length + ' chars');
    check('video title is stored', s['v:' + VIDEO]?.title && !/YouTube$/.test(s['v:' + VIDEO].title), s['v:' + VIDEO]?.title);
    await tell({ type: 'seek', time: 8 }); await sleep(1500);
    const at = await page.ev(`${V}.currentTime`);
    check('clicking a timestamp moves the video', Math.abs(at - 8) < 4, at);

    const panel = await b.open(`chrome-extension://${id}/panel.html`);
    await panel.until("document.readyState === 'complete' && !!window.Exporter");
    await panel.ev("window.confirm = () => true; window.__blobs = []; const o = URL.createObjectURL; URL.createObjectURL = (x) => { __blobs.push(x); return o.call(URL, x); }; document.getElementById('tab-lib').click(); 1");
    const listed = await panel.until("document.querySelector('#videos .video')?.textContent");
    check('library lists the video', listed, listed);
    await panel.ev("document.querySelector('#videos .video').click(); 1");
    const cards = await panel.until("document.querySelectorAll('#frames .card').length");
    check('panel shows every saved frame', cards === f.length, `${cards} of ${f.length}`);
    check('frame pictures load in the panel', await panel.until("[...document.querySelectorAll('#frames img')].every((i) => i.naturalWidth > 0)", 8000));
    await panel.ev("(() => { const t = document.querySelector('#frames textarea'); t.value = 'QA note θ नमस्ते'; t.dispatchEvent(new Event('input', { bubbles: true })); const l = document.querySelector('#frames .meta select'); l.value = 'test'; l.dispatchEvent(new Event('change')); })()");
    await sleep(1000);
    f = await frames(VIDEO);
    check('note and label are saved', f[0].note === 'QA note θ नमस्ते' && f[0].label === 'test', JSON.stringify([f[0].note, f[0].label]));

    const kinds = ['pdf', 'notion', 'obsidian', 'markdown'];
    for (let k = 0; k < kinds.length; k++) {
      await panel.ev(`document.querySelector('[data-kind=${kinds[k]}]').click(); 1`);
      const got = await panel.until(`__blobs.length === ${k + 1}`, 20000);
      const file = path.join(out, 'yt-export-' + kinds[k] + (k ? '.zip' : '.pdf'));
      let ok = false, detail = await panel.ev("document.getElementById('status').textContent");
      if (got) {
        fs.writeFileSync(file, Buffer.from(await panel.ev(`(async () => { const a = new Uint8Array(await __blobs[${k}].arrayBuffer()); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); })()`), 'base64'));
        try {
          if (k) { execFileSync('unzip', ['-tq', file]); const md = execFileSync('unzip', ['-p', file, '*.md']).toString(); ok = md.includes(`watch?v=${VIDEO}&t=`) && md.includes('QA note θ नमस्ते'); detail = ok ? `${fs.statSync(file).size} bytes` : 'markdown is missing the link or note'; }
          else { execFileSync('sips', ['-s', 'format', 'png', file, '--out', file + '.png']); ok = true; detail = `${fs.statSync(file).size} bytes, opens`; }
        } catch (e) { detail = String(e.message).slice(0, 150); }
      }
      check(`export: ${kinds[k]}`, ok, detail);
    }

    await panel.ev("[...document.querySelectorAll('#frames .card')].pop().querySelector('.meta .quiet').click(); 1"); await sleep(900);
    s = await store();
    const left = s['v:' + VIDEO].frames, images = Object.keys(s).filter((k) => k.startsWith('i:')).length;
    check('deleting a frame removes it and its picture', left.length === f.length - 1 && images === left.length, `${left.length} frames, ${images} pictures`);

    await page.goto('https://www.youtube.com/shorts/');
    const short = await page.until(`(location.pathname.match(/^\\/shorts\\/([\\w-]+)/) || [])[1] && ${V}?.videoWidth > 0 && location.pathname.split('/')[2]`, 25000);
    if (short) {
      await page.until("!document.querySelector('.ad-showing')", 30000);
      await tell({ type: 'capture' }); await sleep(1500);
      check('capture works on Shorts', (await frames(short)).length === 1, `short ${short}, toast "${await toast()}"`);
    } else console.log('SKIP  Shorts: YouTube did not open a Short for this fresh profile');
    check('no errors from the extension', !sw.errors.length && !panel.errors.length, [...sw.errors, ...panel.errors].join(' | '));
  } finally { b.close(); done(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); process.exit(1); });
