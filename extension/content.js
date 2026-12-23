(() => {
  if (window.__stillnotes) return;
  window.__stillnotes = true;

  const videoId = () => {
    const short = location.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/);
    if (short) return short[1];
    return location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  };
  const video = () => {
    const all = [...document.querySelectorAll('video')];
    return all.find((v) => !v.paused && v.videoWidth) || all.find((v) => v.videoWidth) || null;
  };
  const adShowing = () => !!document.querySelector('.ad-showing');
  const title = () => document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
  const send = (msg) => chrome.runtime.sendMessage(msg);

  const canvas = (w, h, opts) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return [c, c.getContext('2d', opts)];
  };
  function full(v) {
    const scale = Math.min(1, 1280 / v.videoWidth);
    const [c, x] = canvas(Math.round(v.videoWidth * scale), Math.round(v.videoHeight * scale));
    x.drawImage(v, 0, 0, c.width, c.height);
    return c;
  }
  const jpeg = (c) => c.toDataURL('image/jpeg', 0.88);

  function toast(text) {
    let el = document.getElementById('stillnotes-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'stillnotes-toast';
      el.style.cssText = 'position:fixed;left:24px;bottom:24px;z-index:99999;background:#11131c;color:#fff;padding:10px 16px;border-radius:8px;font:500 14px system-ui';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(() => (el.hidden = true), 1600);
  }

  async function capture() {
    const v = video(), id = videoId();
    if (!v || !id) return toast('No video to capture');
    if (adShowing()) return toast('Ad playing, not captured');
    try {
      const res = await send({ type: 'add', videoId: id, title: title(), image: jpeg(full(v)), frame: { time: v.currentTime, auto: false } });
      toast(!res?.ok ? 'Could not save the frame' : res.duplicate ? 'Already captured' : 'Frame captured');
    } catch {
      toast('Stillnotes was updated. Reload this page.');
    }
  }

  // ---- Auto-capture ----
  let auto = false, ctrlS = false, busy = false, board = null, boardId = null, page = null;
  const [small, sctx] = canvas(Detect.W, Detect.H, { willReadFrequently: true });

  sctx.imageSmoothingQuality = 'high'; // average each cell instead of sampling a few pixels

  async function openBoard(id) {
    const key = 'v:' + id;
    const doc = (await chrome.storage.local.get(key))[key];
    board = new Detect.Board((doc?.frames || []).filter((f) => f.sig).map((f) => ({ id: f.id, sig: Detect.unpack(f.sig) })));
    boardId = id;
    page = null;
  }

  // Cells that never held still are left the plain colour of the board.
  function compose() {
    const [c, x] = canvas(page.width, page.height);
    const tally = new Map();
    const cw = c.width / Detect.W, ch = c.height / Detect.H;
    x.drawImage(page, 0, 0);
    const holes = [];
    const tiny = canvas(Detect.W, Detect.H);
    tiny[1].drawImage(page, 0, 0, Detect.W, Detect.H);
    const d = tiny[1].getImageData(0, 0, Detect.W, Detect.H).data;
    board.comp.forEach((v, i) => {
      if (v === Detect.UNKNOWN) return holes.push(i);
      const k = [d[i * 4] >> 3, d[i * 4 + 1] >> 3, d[i * 4 + 2] >> 3].join();
      const t = tally.get(k) || { n: 0, rgb: [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]] };
      t.n++;
      tally.set(k, t);
    });
    const plain = [...tally.values()].sort((a, b) => b.n - a.n)[0];
    x.fillStyle = plain ? `rgb(${plain.rgb})` : '#000';
    for (const i of holes) x.fillRect(Math.floor((i % Detect.W) * cw), Math.floor(Math.floor(i / Detect.W) * ch), Math.ceil(cw) + 1, Math.ceil(ch) + 1);
    return c;
  }

  async function tick() {
    const v = video(), id = videoId();
    if (!auto || busy || !v || !id || v.paused || v.seeking || adShowing() || location.pathname.startsWith('/shorts')) return;
    busy = true;
    try {
      if (id !== boardId) await openBoard(id);
      const now = full(v), time = v.currentTime;
      if (!page || page.width !== now.width || page.height !== now.height) [page] = canvas(now.width, now.height);
      sctx.drawImage(now, 0, 0, Detect.W, Detect.H);
      const cells = sctx.getImageData(0, 0, Detect.W, Detect.H).data;
      const r = board.tick(Detect.grey(cells), Detect.tint(cells));
      const px = page.getContext('2d'), cw = page.width / Detect.W, ch = page.height / Detect.H;
      if (r.cut) px.clearRect(0, 0, page.width, page.height);
      // Copy settled cells in horizontal runs.
      for (let a = 0; a < r.paint.length;) {
        let b = a;
        while (r.paint[b + 1] === r.paint[b] + 1 && r.paint[b + 1] % Detect.W) b++;
        const x0 = Math.round((r.paint[a] % Detect.W) * cw), x1 = Math.round((r.paint[b] % Detect.W + 1) * cw);
        const row = Math.floor(r.paint[a] / Detect.W), y0 = Math.round(row * ch), y1 = Math.round((row + 1) * ch);
        px.drawImage(now, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
        a = b + 1;
      }
      if (!r.action) return;
      const replace = ['grew', 'popup', 'refine'].includes(r.action) ? r.target : null;
      const res = await send({
        type: 'add', videoId: id, title: title(), image: jpeg(compose()), replace,
        erased: r.action === 'erased' ? r.target : null,
        frame: { time, auto: true, sig: Detect.pack(board.comp) },
      });
      if (res?.ok) board.saved(r.action, res.id);
    } catch (e) {
      if (!chrome.runtime?.id) auto = false; // the extension was updated or removed
      else console.warn('Stillnotes auto-capture:', e);
    } finally {
      busy = false;
    }
  }
  setInterval(tick, 700);

  chrome.storage.local.get(['auto', 'ctrlS']).then((s) => { auto = !!s.auto; ctrlS = !!s.ctrlS; });
  chrome.storage.onChanged.addListener((c) => {
    if (c.auto) { auto = !!c.auto.newValue; boardId = null; }
    if (c.ctrlS) ctrlS = !!c.ctrlS.newValue;
  });
  addEventListener('keydown', (e) => {
    if (ctrlS && videoId() && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 's') {
      e.preventDefault();
      capture();
    }
  }, true);

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.type === 'capture') capture();
    if (msg.type === 'seek') { const v = video(); if (v) v.currentTime = msg.time; }
    reply({ ok: true });
  });

  // Camera button in the player.
  setInterval(() => {
    const bar = document.querySelector('.ytp-right-controls');
    if (!bar || bar.querySelector('.stillnotes-btn')) return;
    const b = document.createElement('button');
    b.className = 'ytp-button stillnotes-btn';
    b.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;vertical-align:top';
    b.title = 'Capture frame (Stillnotes)';
    b.setAttribute('aria-label', b.title);
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '24');
    svg.setAttribute('height', '24');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('fill', '#fff');
    path.setAttribute('d', 'M9 5l-1.5 2H4v12h16V7h-3.5L15 5H9zm3 4.5a3.5 3.5 0 110 7 3.5 3.5 0 010-7z');
    svg.appendChild(path);
    b.appendChild(svg);
    b.addEventListener('click', capture);
    bar.prepend(b);
  }, 1500);
})();
