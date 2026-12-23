(() => {
  if (window.__stillnotes) return;
  window.__stillnotes = true;

  const videoId = () => {
    const short = location.pathname.match(/^\/(?:shorts|live)\/([\w-]+)/);
    if (short) return short[1];
    return location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
  };
  const video = () => {
    // The main player first: hover previews and other extensions can add videos of their own.
    const main = [...document.querySelectorAll('#movie_player video, #shorts-player video')].find((v) => v.videoWidth);
    if (main) return main;
    const all = [...document.querySelectorAll('video')];
    return all.find((v) => !v.paused && v.videoWidth) || all.find((v) => v.videoWidth) || null;
  };
  const adShowing = () => !!document.querySelector('.ad-showing');
  const title = () => document.title.replace(/^\(\d+\)\s*/, '').replace(/ - YouTube$/, '');
  const send = (msg) => chrome.runtime.sendMessage(msg);

  // Seconds to add to the video element's clock to get the stream's. Always 0 for recorded videos.
  const offset = async () => (document.querySelector('#movie_player .ytp-live') && await send({ type: 'liveOffset' })) || 0;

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
    }
    const host = document.fullscreenElement || document.body; // only the fullscreen element is drawn in fullscreen
    if (el.parentNode !== host) host.appendChild(el);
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
      const image = jpeg(full(v)), time = v.currentTime; // before anything slow, so it is the moment they pressed
      const res = await send({ type: 'add', videoId: id, title: title(), image, frame: { time: time + await offset(), auto: false } });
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

  // The saved page is the frame on screen now, with remembered board pasted over whatever is
  // covering it. Anything never seen clear, such as a webcam inset, stays as it is on screen.
  function compose(now, g, c) {
    const [out, x] = canvas(page.width, page.height);
    const W = Detect.W, H = Detect.H, cw = out.width / W, ch = out.height / H, covered = new Uint8Array(W * H);
    x.drawImage(now, 0, 0);
    board.comp.forEach((v, i) => {
      if (v === Detect.UNKNOWN || (Math.abs(v - g[i]) <= 12 && Math.abs(board.compTint[i] - c[i]) <= 6)) return;
      // Neighbours too, so the soft edge of a person goes with them.
      const cx = i % W, cy = (i / W) | 0;
      for (let y = Math.max(0, cy - 1); y <= Math.min(H - 1, cy + 1); y++)
        for (let x1 = Math.max(0, cx - 1); x1 <= Math.min(W - 1, cx + 1); x1++) covered[y * W + x1] = 1;
    });
    for (let i = 0; i < covered.length; i++) {
      if (!covered[i] || board.comp[i] === Detect.UNKNOWN) continue;
      const x0 = Math.round((i % W) * cw), x1 = Math.round((i % W + 1) * cw), row = (i / W) | 0, y0 = Math.round(row * ch), y1 = Math.round((row + 1) * ch);
      x.drawImage(page, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    return out;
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
      const g = Detect.grey(cells), c = Detect.tint(cells), r = board.tick(g, c);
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
        type: 'add', videoId: id, title: title(), image: jpeg(compose(now, g, c)), replace,
        erased: r.action === 'erased' ? r.target : null,
        frame: { time: time + await offset(), auto: true, sig: Detect.pack(board.comp) },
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
    if (msg.type === 'seek') offset().then((o) => { const v = video(); if (v) v.currentTime = Math.max(0, msg.time - o); });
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
