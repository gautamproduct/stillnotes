api('/api/shared/' + encodeURIComponent(new URLSearchParams(location.search).get('t') || 'none'))
  .then((d) => { $('title').textContent = d.title; $('view').append(...sheet(d)); }, (e) => ($('title').textContent = e.message));
