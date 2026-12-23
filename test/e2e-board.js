// node test/e2e-board.js: simulated lecture with someone pacing in front of the board. Each saved page is
// compared with the clean board. The lecture loops after 60 s, so this also covers going back to a board.
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), { launch, sleep, check, done } = require('./cdp');
(async () => {
  const h = spawn(process.execPath, [path.join(__dirname, 'harness.js')], { env: { PATH: process.env.PATH, PORT: 18821 }, stdio: 'ignore' });
  for (let i = 0; i < 40 && !(await fetch('http://localhost:18821/watch').then((r) => r.ok, () => false)); i++) await sleep(250);
  const b = await launch(9353);
  try {
    const tab = await b.attach((await b.list()).find((t) => t.type === 'page')), P = "document.getElementById('panel').contentDocument";
    await tab.goto('http://localhost:18821/watch?v=test123');
    await tab.until(`${P}?.getElementById('auto') && document.querySelector('video').videoWidth > 0`);
    await tab.ev(`${P}.getElementById('auto').click(); 1`);
    await sleep(70000);
    const boards = ['board', 'damping'].map((n) => 'data:image/jpeg;base64,' + fs.readFileSync(path.join(__dirname, `../site/img/${n}.jpg`)).toString('base64'));
    const rows = await tab.ev(`(async () => {
      const px = async (src) => { const im = new Image(); im.src = src; await im.decode(); const c = new OffscreenCanvas(640, 360), x = c.getContext('2d'); x.drawImage(im, 0, 0, 640, 360); return x.getImageData(0, 0, 640, 360).data; };
      const clean = await Promise.all(${JSON.stringify(boards)}.map(px)), out = [];
      for (const f of data['v:test123']?.frames || []) {
        const p = await px(data['i:' + f.id]);
        const off = clean.map((q) => { let n = 0; for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 120) n++; return 400 * n / p.length; });
        out.push({ t: Math.round(f.time), off, img: data['i:' + f.id] });
      }
      return out;
    })()`);
    if (process.env.OUT) rows.forEach((r, i) => fs.writeFileSync(path.join(process.env.OUT, `sim-${i}.jpg`), Buffer.from(r.img.split(',')[1], 'base64')));
    check('each board is saved once', rows.length === 2, rows.map((r) => r.t + 's').join(', '));
    rows.forEach((r, i) => check(`page ${i + 1} is the clean board, no lecturer`, r.off[i] < 0.5, `${r.off[i]?.toFixed(2)}% of pixels differ`));
    check('no script errors', !tab.errors.length, tab.errors.join(' | '));
  } finally { b.close(); h.kill(); done(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); process.exit(1); });
