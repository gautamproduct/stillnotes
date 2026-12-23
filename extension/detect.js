// Slide and board detection on 96x54 greyscale thumbnails. Pure, so it can be tested in Node.
(function (root) {
  const W = 96, H = 54, N = W * H, UNKNOWN = 255;
  const SETTLE = 3;    // ticks a cell must hold still before it counts as board
  const SAME = 0.008;  // share of cells that may differ within "the same picture"

  function grey(rgba) {
    const out = new Uint8Array(rgba.length / 4);
    for (let i = 0; i < out.length; i++) out[i] = Math.min(254, (rgba[i * 4] * 3 + rgba[i * 4 + 1] * 6 + rgba[i * 4 + 2]) / 10);
    return out;
  }

  // Cells never seen in one of the pictures say nothing about change.
  function diff(a, b) {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== UNKNOWN && b[i] !== UNKNOWN && Math.abs(a[i] - b[i]) > 28) n++;
    return n / a.length;
  }

  function background(g) {
    const hist = new Array(16).fill(0);
    for (const v of g) if (v !== UNKNOWN) hist[v >> 4]++;
    return hist.indexOf(Math.max(...hist)) * 16 + 8;
  }

  // Share of the writing in `saved` that is still there in `next`.
  function inkKept(saved, next) {
    const bg = background(saved);
    let total = 0, kept = 0;
    for (let i = 0; i < saved.length; i++) {
      if (saved[i] === UNKNOWN || next[i] === UNKNOWN || Math.abs(saved[i] - bg) <= 25) continue;
      total++;
      if (Math.abs(saved[i] - next[i]) <= Math.abs(saved[i] - bg) / 2) kept++;
    }
    return total ? kept / total : 0;
  }

  // Cells holding writing that is present in `a` and gone in `b`.
  function inkLost(sig, a, b) {
    const bg = background(sig);
    let n = 0;
    for (let i = 0; i < sig.length; i++) {
      const ink = Math.abs(sig[i] - bg);
      if (sig[i] === UNKNOWN || a[i] === UNKNOWN || b[i] === UNKNOWN || ink <= 25) continue;
      if (Math.abs(sig[i] - a[i]) <= ink / 2 && Math.abs(sig[i] - b[i]) > ink / 2) n++;
    }
    return n;
  }

  class Board {
    constructor(history = []) {
      this.history = history; // [{id, sig}] of slides already saved for this video
      this.comp = new Uint8Array(N).fill(UNKNOWN);
      this.still = new Uint8Array(N);
      this.last = null;
      this.current = null;    // {id, sig} of the slide being shown
      this.before = null;     // that slide before its latest addition
      this.sinceGrowth = 0;
      this.peakLoss = 0;      // most writing lost in one tick since the last save
      this.sinceSave = 0;
    }

    // Returns {cut, paint, action, target}. `paint` lists cells to copy from this video frame.
    tick(g) {
      const out = { cut: false, paint: [], action: null, target: null };
      if (!this.last) { this.last = g; return out; }
      let moved = 0;
      for (let i = 0; i < N; i++) if (this.still[i] < 250) this.still[i]++;
      for (let i = 0; i < N; i++) {
        if (Math.abs(g[i] - this.last[i]) <= 12) continue;
        moved++;
        // Neighbours restart too, so the soft edge of a moving person isn't kept.
        const cx = i % W, cy = (i / W) | 0;
        for (let y = Math.max(0, cy - 1); y <= Math.min(H - 1, cy + 1); y++)
          for (let x = Math.max(0, cx - 1); x <= Math.min(W - 1, cx + 1); x++) this.still[y * W + x] = 0;
      }
      if (this.current) this.peakLoss = Math.max(this.peakLoss, inkLost(this.current.sig, this.last, g));
      this.last = g;
      this.sinceGrowth++;
      this.sinceSave++;
      if (moved / N > 0.5) {
        out.cut = true;
        this.comp.fill(UNKNOWN);
        this.still.fill(0);
        return out;
      }
      let known = 0, fresh = 0;
      for (let i = 0; i < N; i++) {
        // Every settled cell is repainted: thin strokes barely move a cell's average.
        if (this.still[i] >= SETTLE) {
          if (this.comp[i] === UNKNOWN || Math.abs(this.comp[i] - g[i]) > 12) fresh++;
          this.comp[i] = g[i];
          out.paint.push(i);
        }
        if (this.comp[i] !== UNKNOWN) known++;
      }
      // Wait until the picture has mostly been seen and has stopped filling in.
      if (known / N < 0.6 || fresh / N > 0.005) return out;

      const cur = this.current;
      if (cur && diff(cur.sig, this.comp) < SAME) {
        // Same slide, but a little more of it has been uncovered since it was saved.
        let better = 0;
        for (let i = 0; i < N; i++) if (this.comp[i] !== UNKNOWN && (cur.sig[i] === UNKNOWN || Math.abs(cur.sig[i] - this.comp[i]) > 6)) better++;
        // Never while writing is disappearing, or a half-wiped board would replace the full one.
        if (better >= 4 && this.sinceSave >= 6 && !inkLost(cur.sig, cur.sig, this.comp)) { out.action = 'refine'; out.target = cur.id; }
        return out;
      }
      const seen = this.history.find((h) => h !== cur && diff(h.sig, this.comp) < SAME);
      if (cur && this.before && this.sinceGrowth < 30 && diff(this.before, this.comp) < SAME) {
        out.action = 'popup';        // something appeared, then went away again
        out.target = cur.id;
      } else if (seen) {
        this.current = seen;         // rewatching: already saved
        this.before = null;
        this.peakLoss = 0;
      } else if (!cur) {
        out.action = 'new';
      } else {
        const kept = inkKept(cur.sig, this.comp);
        out.target = cur.id;
        // A slide change drops the old writing at once; wiping a board takes several ticks.
        const sudden = this.peakLoss >= 0.6 * inkLost(cur.sig, cur.sig, this.comp);
        out.action = kept > 0.9 ? 'grew' : kept > 0.25 && !sudden ? 'erased' : 'new';
      }
      return out;
    }

    // Call after the picture for `action` was stored under `id`.
    saved(action, id) {
      const sig = this.comp.slice();
      if (action === 'refine') {
        this.current.sig = sig;
        this.current.id = id;
      } else if (action === 'grew' || action === 'popup') {
        this.before = action === 'grew' ? this.current.sig : null;
        this.sinceGrowth = 0;
        this.current.sig = sig;
        this.current.id = id;
      } else {
        this.current = { id, sig };
        this.history.push(this.current);
        this.before = null;
      }
      this.peakLoss = 0;
      this.sinceSave = 0;
      return sig;
    }
  }

  const pack = (sig) => btoa(String.fromCharCode(...sig));
  const unpack = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  root.Detect = { W, H, UNKNOWN, grey, diff, inkKept, Board, pack, unpack };
})(globalThis);
