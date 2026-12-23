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

  // Red against blue, so clothes as bright as the board still count as different from it.
  function tint(rgba) {
    const out = new Uint8Array(rgba.length / 4);
    for (let i = 0; i < out.length; i++) out[i] = 128 + (rgba[i * 4] - rgba[i * 4 + 2]) / 2;
    return out;
  }

  // Cells never seen in one of the pictures say nothing about change.
  function diff(a, b) {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i] !== UNKNOWN && b[i] !== UNKNOWN && Math.abs(a[i] - b[i]) > 28) n++;
    return n / a.length;
  }

  // How far each cell stands out from the board around it. The local median copes with
  // uneven light and chalk dust, which one background shade for the whole board can't.
  const inkCache = new WeakMap();
  function inkOf(sig) {
    if (inkCache.has(sig)) return inkCache.get(sig);
    const R = 8, out = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = sig[y * W + x];
      if (v === UNKNOWN) continue;
      const hist = new Uint16Array(64);
      let n = 0;
      for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++)
        for (let i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) {
          const c = sig[j * W + i];
          if (c !== UNKNOWN) { hist[c >> 2]++; n++; }
        }
      let k = 0;
      for (let sum = hist[0]; sum * 2 < n; sum += hist[++k]);
      const d = Math.abs(v - (k * 4 + 2));
      out[y * W + x] = d > 16 ? d : 0;
    }
    inkCache.set(sig, out);
    return out;
  }

  // Share of the writing in `saved` that is still there in `next`.
  function inkKept(saved, next) {
    const ink = inkOf(saved);
    let total = 0, kept = 0;
    for (let i = 0; i < N; i++) {
      if (!ink[i] || next[i] === UNKNOWN) continue;
      total++;
      if (Math.abs(saved[i] - next[i]) <= ink[i] / 2) kept++;
    }
    return total ? kept / total : 0;
  }

  // Cells holding writing that is present in `a` and gone in `b`.
  function inkLost(sig, a, b) {
    const ink = inkOf(sig);
    let n = 0;
    for (let i = 0; i < N; i++) {
      if (!ink[i] || a[i] === UNKNOWN || b[i] === UNKNOWN) continue;
      if (Math.abs(sig[i] - a[i]) <= ink[i] / 2 && Math.abs(sig[i] - b[i]) > ink[i] / 2) n++;
    }
    return n;
  }

  // Writing in `saved` that `next` no longer has. Lost cells that also changed colour were
  // someone standing there when the page was saved, not writing, so they don't count. Nor do cells
  // beside a patch that was still moving at the time, which is the rest of that person.
  function writingGone(saved, savedTint, next, nextTint) {
    const ink = inkOf(saved);
    let n = 0;
    for (let i = 0; i < N; i++) {
      if (!ink[i] || next[i] === UNKNOWN || Math.abs(saved[i] - next[i]) <= ink[i] / 2) continue;
      if (savedTint && Math.abs(savedTint[i] - nextTint[i]) > 6) continue;
      const cx = i % W, cy = (i / W) | 0;
      let moving = 0;
      for (let y = Math.max(0, cy - 3); y <= Math.min(H - 1, cy + 3); y++)
        for (let x = Math.max(0, cx - 3); x <= Math.min(W - 1, cx + 3); x++) if (saved[y * W + x] === UNKNOWN) moving++;
      if (moving < 4) n++;
    }
    return n;
  }

  // Did a person step out of (or into) the picture between the saved page and now? People are solid
  // shapes that leave bit by bit. Writing is thin, and slides swap pictures all at once.
  // Returns 'left', 'arrived' or null.
  function someone(cur, comp, compTint, still) {
    if (!cur.tint) return null;
    const R = 4, sum = new Uint32Array((W + 1) * (H + 1)), changed = new Uint8Array(N), area = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0, row = 0; x < W; x++) {
      const i = y * W + x;
      // A cell that never settled before the save shows whoever was moving there.
      changed[i] = comp[i] !== UNKNOWN && (cur.sig[i] === UNKNOWN || Math.abs(cur.sig[i] - comp[i]) > 12 || Math.abs(cur.tint[i] - compTint[i]) > 4) ? 1 : 0;
      row += changed[i];
      sum[(y + 1) * (W + 1) + x + 1] = sum[y * (W + 1) + x + 1] + row;
    }
    const box = (x0, y0, x1, y1) => sum[y1 * (W + 1) + x1] - sum[y0 * (W + 1) + x1] - sum[y1 * (W + 1) + x0] + sum[y0 * (W + 1) + x0];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1), y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
      if (box(x0, y0, x1, y1) < 0.75 * (x1 - x0) * (y1 - y0)) continue;
      for (let b = Math.max(0, y - 6); b < Math.min(H, y + 7); b++) for (let a = Math.max(0, x - 6); a < Math.min(W, x + 7); a++) area[b * W + a] = 1;
    }
    const when = [], ringG = [], ringT = [];
    let rest = 0;
    for (let i = 0; i < N; i++) {
      if (area[i]) { if (changed[i]) when.push(still[i]); continue; }
      if (cur.sig[i] !== UNKNOWN && comp[i] !== UNKNOWN && Math.abs(cur.sig[i] - comp[i]) > 28) rest++;
      const x = i % W;
      if (comp[i] !== UNKNOWN && ((x > 2 && area[i - 3]) || (x < W - 3 && area[i + 3]) || (i >= 3 * W && area[i - 3 * W]) || (i < N - 3 * W && area[i + 3 * W]))) { ringG.push(comp[i]); ringT.push(compTint[i]); }
    }
    if (when.length < 60 || ringG.length < 10 || rest / N >= SAME) return null;
    const mid = (a, q = 0.5) => a.sort((m, n) => m - n)[Math.floor((a.length - 1) * q)];
    if (mid(when, 0.9) - mid(when, 0.1) < 3) return null;
    // Whichever version looks more like the board around it is the one without the person.
    const g = mid(ringG), t = mid(ringT);
    let was = 0, is = 0;
    for (let i = 0; i < N; i++) if (area[i] && changed[i]) {
      if (cur.sig[i] === UNKNOWN || Math.abs(cur.sig[i] - g) > 14 || Math.abs(cur.tint[i] - t) > 4) was++;
      if (Math.abs(comp[i] - g) > 14 || Math.abs(compTint[i] - t) > 4) is++;
    }
    return was > 1.3 * is ? 'left' : is > 1.3 * was ? 'arrived' : null;
  }

  const NO_TINT = new Uint8Array(N);

  class Board {
    constructor(history = []) {
      this.history = history; // [{id, sig}] of slides already saved for this video
      this.comp = new Uint8Array(N).fill(UNKNOWN);
      this.still = new Uint8Array(N);
      this.guess = new Uint8Array(N);  // majority vote for cells only glimpsed between movements
      this.guessTint = new Uint8Array(N);
      this.compTint = new Uint8Array(N);
      this.votes = new Uint8Array(N);
      this.last = null;
      this.current = null;    // {id, sig} of the slide being shown
      this.before = null;     // that slide before its latest addition
      this.sinceGrowth = 0;
      this.losses = [];       // writing lost in each of the last few ticks
      this.recoloured = 0;    // cells whose colour was corrected since the last save
      this.hidden = 0;        // ticks for which part of the writing has been missing
      this.sinceSave = 0;
      this.turned = false;    // the slide was swapped for another one with the same background
    }

    // Returns {cut, paint, action, target}. `paint` lists cells to copy from this video frame.
    tick(g, c = NO_TINT) {
      const out = { cut: false, paint: [], action: null, target: null };
      if (!this.last) { this.last = g; this.lastTint = c; return out; }
      let moved = 0;
      for (let i = 0; i < N; i++) if (this.still[i] < 250) this.still[i]++;
      for (let i = 0; i < N; i++) {
        if (Math.abs(g[i] - this.last[i]) <= 12 && Math.abs(c[i] - this.lastTint[i]) <= 6) continue;
        moved++;
        // Neighbours restart too, so the soft edge of a moving person isn't kept.
        const cx = i % W, cy = (i / W) | 0;
        for (let y = Math.max(0, cy - 1); y <= Math.min(H - 1, cy + 1); y++)
          for (let x = Math.max(0, cx - 1); x <= Math.min(W - 1, cx + 1); x++) this.still[y * W + x] = 0;
      }
      this.losses.push(this.current ? inkLost(this.current.sig, this.last, g) : 0);
      if (this.losses.length > 8) this.losses.shift();
      // A new slide on the same background moves few cells, but most of the writing goes at once.
      const ink = inkOf(this.last);
      let shown = 0, gone = 0;
      for (let i = 0; i < N; i++) {
        if (!ink[i] || this.comp[i] === UNKNOWN || Math.abs(this.comp[i] - this.last[i]) > 12) continue;
        shown++;
        if (Math.abs(this.last[i] - g[i]) > ink[i] / 2) gone++;
      }
      const swapped = shown >= 40 && gone / shown > 0.4;
      this.last = g;
      this.lastTint = c;
      this.sinceGrowth++;
      this.sinceSave++;
      if (moved / N > 0.5 || swapped) {
        out.cut = true;
        // A camera cut moves most of the picture. This moved little, yet the writing went: a new slide.
        this.turned = moved / N <= 0.5;
        this.comp.fill(UNKNOWN);
        this.still.fill(0);
        this.votes.fill(0);
        return out;
      }
      let known = 0, fresh = 0;
      for (let i = 0; i < N; i++) {
        // Every settled cell is repainted: thin strokes barely move a cell's average.
        const agrees = Math.abs(this.guess[i] - g[i]) <= 12 && Math.abs(this.guessTint[i] - c[i]) <= 6;
        if (this.votes[i] === 0) { this.guess[i] = g[i]; this.guessTint[i] = c[i]; this.votes[i] = 1; }
        else if (!agrees) this.votes[i]--;
        else if (this.votes[i] < 14) this.votes[i]++;
        // Fills gaps, and also corrects a cell where someone paused for a moment.
        const glimpsed = agrees && this.still[i] >= 1 && this.votes[i] >= (this.comp[i] === UNKNOWN ? 5 : 8);
        if (this.still[i] >= SETTLE || glimpsed) {
          if (this.comp[i] === UNKNOWN || Math.abs(this.comp[i] - g[i]) > 12) fresh++;
          if (Math.abs(this.compTint[i] - c[i]) > 6) this.recoloured++;
          this.comp[i] = g[i];
          this.compTint[i] = c[i];
          out.paint.push(i);
        }
        if (this.comp[i] !== UNKNOWN) known++;
      }
      // Wait until the picture has mostly been seen and has stopped filling in.
      if (known / N < 0.6 || fresh / N > 0.005) return out;

      const cur = this.current;
      const who = cur && someone(cur, this.comp, this.compTint, this.still);
      if (who === 'arrived') return out; // the saved page is the better one
      if (who === 'left') {
        if (this.sinceSave >= 4) { out.action = 'refine'; out.target = cur.id; }
        return out;
      }
      if (cur && diff(cur.sig, this.comp) < SAME) {
        this.turned = false;
        this.hidden = 0;
        // Same slide, but a little more of it has been uncovered since it was saved.
        let better = 0, worse = 0, filled = 0;
        for (let i = 0; i < N; i++) if (this.comp[i] === UNKNOWN && cur.sig[i] !== UNKNOWN) worse++;
        for (let i = 0; i < N; i++) if (this.comp[i] !== UNKNOWN && cur.sig[i] === UNKNOWN) filled++;
        for (let i = 0; i < N; i++) if (this.comp[i] !== UNKNOWN && (cur.sig[i] === UNKNOWN || Math.abs(cur.sig[i] - this.comp[i]) > 6)) better++;
        // Never while writing is disappearing, or a half-wiped board would replace the full one.
        // A few lost cells are fine when far more is uncovered: wiping never uncovers anything.
        if ((better >= 4 || this.recoloured >= 4) && this.sinceSave >= 6 && !worse && writingGone(cur.sig, cur.tint, this.comp, this.compTint) <= filled / 3) { out.action = 'refine'; out.target = cur.id; }
        return out;
      }
      const seen = this.history.find((h) => h !== cur && diff(h.sig, this.comp) < SAME);
      if (cur && this.before && this.sinceGrowth < 30 && diff(this.before, this.comp) < SAME) {
        out.action = 'popup';        // something appeared, then went away again
        out.target = cur.id;
      } else if (seen) {
        this.current = seen;         // rewatching: already saved
        this.before = null;
        this.hidden = 0;
      } else if (!cur) {
        out.action = 'new';
      } else {
        const kept = inkKept(cur.sig, this.comp);
        // Mostly intact writing may just be behind someone, so give them time to move.
        if (!this.turned && kept > 0.5 && kept <= 0.9 && ++this.hidden < 15) return out;
        out.target = cur.id;
        // A slide change drops the old writing at once; wiping a board takes several ticks.
        const sudden = this.turned || Math.max(...this.losses) >= 0.4 * inkLost(cur.sig, cur.sig, this.comp);
        out.action = kept > 0.9 ? 'grew' : kept > 0.25 && !sudden ? 'erased' : 'new';
      }
      return out;
    }

    // Call after the picture for `action` was stored under `id`.
    saved(action, id) {
      const sig = this.comp.slice(), tint = this.compTint.slice();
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
      this.current.tint = tint;
      this.hidden = 0;
      this.recoloured = 0;
      this.sinceSave = 0;
      this.turned = false;
      return sig;
    }
  }

  const pack = (sig) => btoa(String.fromCharCode(...sig));
  const unpack = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  root.Detect = { W, H, UNKNOWN, grey, tint, diff, inkKept, Board, pack, unpack };
})(globalThis);
