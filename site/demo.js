(() => {
  const slides = [
    ['Three things control the cup', '<circle cx="150" cy="220" r="58" fill="#d3f05c"/><circle cx="320" cy="220" r="58" fill="#7fc3a2"/><circle cx="490" cy="220" r="58" fill="#e8b27d"/><g fill="#10261d" font-size="20" text-anchor="middle"><text x="150" y="227">Grind</text><text x="320" y="227">Time</text><text x="490" y="227">Heat</text></g>', 'Change one at a time.'],
    ['Extraction over time', '<path d="M90 300V130M90 300H560" stroke="#7d978a" stroke-width="2"/><path d="M90 298C170 180 250 150 550 140" stroke="#d3f05c" stroke-width="6" fill="none"/><g fill="#cfdcd3" font-size="17"><text x="110" y="326">sour</text><text x="300" y="326">balanced</text><text x="490" y="326">bitter</text></g>', 'Most of the flavour comes early.'],
    ['Grind size and surface', '<rect x="90" y="150" width="130" height="130" rx="10" fill="#e8b27d"/><g fill="#e8b27d"><rect x="340" y="150" width="58" height="58" rx="6"/><rect x="412" y="150" width="58" height="58" rx="6"/><rect x="340" y="222" width="58" height="58" rx="6"/><rect x="412" y="222" width="58" height="58" rx="6"/></g><path d="M245 215h65m-14-12 14 12-14 12" stroke="#fff" stroke-width="4" fill="none"/>', 'Same coffee, more surface.'],
  ];
  const art = ([title, body]) => `<rect width="640" height="360" fill="#143227"/><text x="48" y="78" fill="#fff" font-size="32" font-family="Georgia,serif">${title}</text><g font-family="system-ui">${body}</g>`;
  const LEN = 24;
  let t = 0, playing = !matchMedia('(prefers-reduced-motion:reduce)').matches, shown = -1;
  const saved = new Set(), at = () => Math.floor(t / (LEN / slides.length));
  const clock = () => `${Math.floor(t * 12 / 60)}:${String(Math.floor(t * 12) % 60).padStart(2, '0')}`;
  function draw() {
    if (at() !== shown) $('slide').innerHTML = art(slides[(shown = at())]);
    $('demo-time').textContent = clock();
    document.querySelector('.track i').style.width = (t / LEN) * 100 + '%';
    $('demo-play').textContent = playing ? '❚❚' : '▶';
    $('demo-play').ariaLabel = playing ? 'Pause the demo' : 'Play the demo';
  }
  setInterval(() => { if (playing) { t = (t + 0.1) % LEN; draw(); } }, 100);
  $('demo-play').onclick = () => { playing = !playing; draw(); };
  $('demo-capture').onclick = () => {
    const flash = document.querySelector('.flash');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    const i = at();
    if (saved.has(i)) return;
    if (!saved.size) $('demo-list').replaceChildren();
    saved.add(i);
    const card = el('div', { className: 'mini' });
    card.innerHTML = `<svg viewBox="0 0 640 360" aria-hidden="true">${art(slides[i])}</svg>`;
    card.append(el('p', {}, el('b', { textContent: '▶ ' + clock() }), ' ' + slides[i][2]));
    $('demo-list').prepend(card);
    $('demo-count').textContent = `${saved.size} frame${saved.size === 1 ? '' : 's'}`;
  };
  draw();
  const pills = [...document.querySelectorAll('#sorter button')];
  for (const b of pills) b.onclick = () => {
    for (const p of pills) p.setAttribute('aria-pressed', p === b);
    for (const li of document.querySelectorAll('#sorter li')) li.classList.toggle('off', !!b.dataset.f && li.dataset.l !== b.dataset.f);
  };
})();
