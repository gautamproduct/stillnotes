// PDF, ZIP and Markdown writers with no dependencies.
(function (root) {
  const LABELS = { key: 'Key idea', test: 'On the test', again: 'Watch again', done: 'Got it' };
  const stamp = (s) => {
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
  };
  const link = (id, t) => `https://www.youtube.com/watch?v=${id}&t=${Math.floor(t)}s`;
  const slug = (s) => (s.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'notes');
  const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const enc = new TextEncoder();

  function markdown(doc, frames, flavour) {
    const images = [];
    let md = '';
    if (flavour === 'obsidian') {
      const tags = [...new Set(['stillnotes', ...frames.map((f) => f.label).filter(Boolean)])];
      md += `---\nsource: https://www.youtube.com/watch?v=${doc.videoId}\ntags:\n${tags.map((t) => '  - ' + t).join('\n')}\n---\n\n`;
    }
    md += `# ${doc.title}\n\n[Watch on YouTube](https://www.youtube.com/watch?v=${doc.videoId})\n`;
    frames.forEach((f, i) => {
      const name = `images/${String(i + 1).padStart(3, '0')}.jpg`;
      images.push({ name, data: bytes(f.image) });
      md += `\n## [${stamp(f.time)}](${link(doc.videoId, f.time)})${f.label ? ' · ' + LABELS[f.label] : ''}${f.erased ? ' · Before erase' : ''}\n\n![Frame at ${stamp(f.time)}](${name})\n`;
      if (f.note) md += `\n${f.note}\n`;
      if (f.label && flavour === 'obsidian') md += `\n#${f.label}\n`;
    });
    return { md, images };
  }

  const CRC = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc32 = (d) => {
    let c = 0xffffffff;
    for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  // Uncompressed ZIP with UTF-8 names. JPEGs don't shrink further anyway.
  function zip(files) {
    const parts = [], dir = [];
    let offset = 0;
    const rec = (size, fields) => {
      const v = new DataView(new ArrayBuffer(size));
      for (const [at, val, len] of fields) len === 4 ? v.setUint32(at, val, true) : v.setUint16(at, val, true);
      return new Uint8Array(v.buffer);
    };
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const local = rec(30, [[0, 0x04034b50, 4], [4, 20], [6, 0x800], [12, 0x21], [14, crc, 4], [18, data.length, 4], [22, data.length, 4], [26, name.length]]);
      dir.push(rec(46, [[0, 0x02014b50, 4], [4, 20], [6, 20], [8, 0x800], [14, 0x21], [16, crc, 4], [20, data.length, 4], [24, data.length, 4], [28, name.length], [42, offset, 4]]), name);
      parts.push(local, name, data);
      offset += local.length + name.length + data.length;
    }
    const size = dir.reduce((n, p) => n + p.length, 0);
    const end = rec(22, [[0, 0x06054b50, 4], [8, files.length], [10, files.length], [12, size, 4], [16, offset, 4]]);
    return new Blob([...parts, ...dir, end], { type: 'application/zip' });
  }

  // pages: [{jpeg: Uint8Array, width, height, links: [{rect:[x1,y1,x2,y2], url}]}] on A4.
  function pdf(pages) {
    const chunks = [], offsets = [];
    let length = 0;
    const push = (x) => {
      const b = typeof x === 'string' ? enc.encode(x) : x;
      chunks.push(b);
      length += b.length;
    };
    const obj = (n, body, stream) => {
      offsets[n] = length;
      push(`${n} 0 obj\n${body}\n`);
      if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); }
      push('endobj\n');
    };
    push('%PDF-1.4\n');
    let next = 3;
    const kids = [];
    for (const p of pages) {
      const page = next++, content = next++, image = next++;
      const annots = p.links.map(() => next++);
      kids.push(`${page} 0 R`);
      obj(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I ${image} 0 R >> >> /Contents ${content} 0 R /Annots [${annots.map((a) => a + ' 0 R').join(' ')}] >>`);
      const draw = 'q 595 0 0 842 0 0 cm /I Do Q';
      obj(content, `<< /Length ${draw.length} >>`, draw);
      obj(image, `<< /Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`, p.jpeg);
      p.links.forEach((l, i) => obj(annots[i], `<< /Type /Annot /Subtype /Link /Rect [${l.rect.join(' ')}] /Border [0 0 0] /A << /S /URI /URI (${l.url.replace(/[()\\]/g, '\\$&')}) >> >>`));
    }
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${kids.length} >>`);
    const xref = length;
    push(`xref\n0 ${next}\n0000000000 65535 f \n`);
    for (let n = 1; n < next; n++) push(`${String(offsets[n]).padStart(10, '0')} 00000 n \n`);
    push(`trailer\n<< /Size ${next} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
    return new Blob(chunks, { type: 'application/pdf' });
  }

  function wrap(ctx, text, width) {
    const lines = [];
    for (const para of text.split('\n')) {
      let line = '';
      for (let word of para.split(' ')) {
        const tryLine = line ? line + ' ' + word : word;
        if (ctx.measureText(tryLine).width <= width) { line = tryLine; continue; }
        if (line) lines.push(line);
        while (ctx.measureText(word).width > width) {
          let n = word.length;
          while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
          lines.push(word.slice(0, n));
          word = word.slice(n);
        }
        line = word;
      }
      lines.push(line);
    }
    return lines;
  }

  // Pages are drawn on a canvas so any script (Hindi, Greek, emoji) comes out right.
  async function notesPdf(doc, frames, watermark) {
    const W = 1240, H = 1754, M = 80, pages = [];
    const pt = (v) => +((v * 595) / W).toFixed(2);
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i], img = new Image();
      img.src = f.image;
      await img.decode();
      let c, x, y, links;
      const start = () => {
        c = document.createElement('canvas');
        c.width = W; c.height = H;
        x = c.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
        x.fillStyle = '#555'; x.textBaseline = 'top'; x.font = '24px system-ui';
        x.fillText(wrap(x, doc.title, W - 2 * M)[0], M, 48);
        x.fillText(`${pages.length + 1}`, W - M, H - 60);
        if (watermark) x.fillText('Made with Stillnotes', M, H - 60);
        y = 110; links = [];
      };
      const finish = () => pages.push({ jpeg: bytes(c.toDataURL('image/jpeg', 0.9)), width: W, height: H, links });
      start();
      const scale = Math.min((W - 2 * M) / img.width, 900 / img.height);
      const iw = img.width * scale, ih = img.height * scale;
      x.drawImage(img, (W - iw) / 2, y, iw, ih);
      y += ih + 32;
      x.font = '600 32px system-ui'; x.fillStyle = '#1557b0';
      const head = `▶ ${stamp(f.time)}`;
      x.fillText(head, M, y);
      const hw = x.measureText(head).width;
      links.push({ rect: [pt(M), pt(H - y - 40), pt(M + hw), pt(H - y)], url: link(doc.videoId, f.time) });
      if (f.label) { x.fillStyle = '#12372a'; x.fillText(LABELS[f.label], M + hw + 32, y); }
      y += 62;
      x.font = '30px system-ui'; x.fillStyle = '#111';
      const lines = f.note ? wrap(x, f.note, W - 2 * M) : [];
      for (const line of lines) {
        if (y > H - 130) { finish(); start(); x.font = '30px system-ui'; x.fillStyle = '#111'; }
        x.fillText(line, M, y);
        y += 44;
      }
      finish();
    }
    return pdf(pages);
  }

  root.Exporter = { LABELS, stamp, link, slug, markdown, zip, pdf, notesPdf, crc32 };
})(typeof globalThis !== 'undefined' ? globalThis : this);
