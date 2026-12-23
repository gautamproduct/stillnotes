(() => {
  // The lecturer is on screen at 5:41, but the saved page is the clean board.
  const scenes = [
    { from: 128, save: 'hall', note: 'Deck hangs from the cable, so it’s free to swing.', label: 'Key idea' },
    { from: 341, save: 'board', note: 'Small pushes at the right rhythm add up. Like pushing a swing.', label: 'On the test' },
    { from: 557, save: 'damping', note: 'Dampers turn the motion into heat. Look up tuned mass.', label: 'Watch again' },
  ];
  const EACH = 6, TOTAL = 702, saved = new Set([0]);
  const imgs = [...document.querySelectorAll('.video > img')];
  let t = 0, playing = !matchMedia('(prefers-reduced-motion:reduce)').matches;
  const now = () => Math.floor(t / EACH) % 3, seconds = () => scenes[now()].from + Math.floor(t % EACH);
  const replay = (node) => { node.classList.remove('go'); void node.offsetWidth; node.classList.add('go'); };
  function draw() {
    imgs.forEach((im, i) => im.classList.toggle('on', i === now()));
    $('demo-time').textContent = `${stamp(seconds())} / ${stamp(TOTAL)}`;
    document.querySelector('.track i').style.width = (seconds() / TOTAL) * 100 + '%';
    $('demo-play').textContent = playing ? '❚❚' : '▶';
    $('demo-play').ariaLabel = playing ? 'Pause the demo' : 'Play the demo';
  }
  function save(auto) {
    const i = now(), s = scenes[i];
    if (saved.has(i)) return;
    saved.add(i);
    replay(document.querySelector('.flash'));
    const p = el('p', { className: 'typing', role: 'textbox', ariaLabel: 'Note' });
    try { p.contentEditable = 'plaintext-only'; } catch { p.contentEditable = 'true'; }
    const shot = el('div', { className: 'shot' }, el('img', { src: `img/${s.save}.jpg`, alt: '' }), el('i', { textContent: stamp(seconds()) }));
    if (auto) shot.append(el('i', { className: 'r', textContent: 'Auto' }));
    $('demo-list').prepend(el('div', { className: 'mini new' }, shot, p, el('em', { textContent: s.label })));
    $('demo-list').scrollTop = 0;
    $('demo-count').textContent = `${saved.size} frames`;
    let n = 0;
    const type = setInterval(() => {
      const mine = document.activeElement === p; // the visitor started typing: leave it to them
      if (!mine) p.textContent = s.note.slice(0, ++n);
      if (mine || n >= s.note.length) { clearInterval(type); p.className = ''; }
    }, 24);
  }
  setInterval(() => {
    if (!playing) return;
    t = (t + 0.25) % (EACH * 3);
    draw();
    if (t % EACH >= 1.5) save(true); // auto-capture, once the slide has settled
  }, 250);
  $('demo-play').onclick = () => { playing = !playing; draw(); };
  $('demo-capture').onclick = () => {
    if (saved.size === 3) { $('demo-toast').textContent = 'All saved. Now try it on a real lecture.'; return replay($('demo-toast')); }
    if (saved.has(now())) { t = [0, 1, 2].find((i) => !saved.has(i)) * EACH; draw(); }
    save(false);
  };
  draw();
  const cmp = $('compare'), range = cmp.querySelector('input');
  range.oninput = () => cmp.style.setProperty('--x', range.value + '%');
  const pills = [...document.querySelectorAll('#sorter button')];
  for (const b of pills) b.onclick = () => {
    for (const p of pills) p.setAttribute('aria-pressed', p === b);
    for (const li of document.querySelectorAll('#sorter li')) li.classList.toggle('off', !!b.dataset.f && li.dataset.l !== b.dataset.f);
  };
})();
