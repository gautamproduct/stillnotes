(() => {
  const film = document.querySelector('.film video');
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) { film.autoplay = false; film.pause(); }
  const cmp = $('compare'), range = cmp.querySelector('input');
  range.oninput = () => cmp.style.setProperty('--x', range.value + '%');
  const pills = [...document.querySelectorAll('#sorter button')];
  for (const b of pills) b.onclick = () => {
    for (const p of pills) p.setAttribute('aria-pressed', p === b);
    for (const li of document.querySelectorAll('#sorter li')) li.classList.toggle('off', !!b.dataset.f && li.dataset.l !== b.dataset.f);
  };
})();
