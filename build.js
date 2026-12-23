// node build.js: assembles the website and the extension download into public/.
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
require('./extension/config.js');
require('./extension/export.js');
const url = (process.env.SITE_URL || STILLNOTES.SITE_URL || '').replace(/\/$/, '');

const pages = {
  'index.html': ['Stillnotes: turn YouTube lectures into exam notes', 'Free Chrome extension that saves every slide from a YouTube lecture as you watch, keeps your notes under each one, and exports a clean PDF.'],
  'guides/index.html': ['Guides to learning from video | Stillnotes', 'Short, practical guides to taking notes from video lectures and tutorials.'],
  'guides/two-pass-notes.html': ['Watch once to collect, once to think | Stillnotes', 'A two-pass way to take notes from a lecture video without pausing every minute.'],
  'guides/auto-capture-tips.html': ['Getting clean pages from auto-capture | Stillnotes', 'Which videos suit automatic slide capture, how presenters are handled, and when to capture by hand.'],
  'guides/notion-and-obsidian.html': ['Moving video notes into Notion or Obsidian | Stillnotes', 'Step by step: import YouTube notes with their images, tags and timestamps.'],
  'privacy.html': ['Privacy | Stillnotes', 'What Stillnotes stores, where it is kept, and how to delete it.'],
  'account.html': ['Your account | Stillnotes', 'Manage your Stillnotes plan and cloud library.', 'noindex'],
  'shared.html': ['Shared notes | Stillnotes', 'Notes shared with Stillnotes.', 'noindex'],
};
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

fs.rmSync(at('public'), { recursive: true, force: true });
fs.mkdirSync(at('public/guides'), { recursive: true });
const guides = Object.entries(pages).filter(([f]) => /^guides\/(?!index)/.test(f))
  .map(([f, [t, d]]) => `<a href="${path.basename(f)}"><b>${esc(t.split(' | ')[0])}</b><br>${esc(d)}</a>`).join('');

for (const [file, [title, description, robots]] of Object.entries(pages)) {
  const up = file.includes('/') ? '../' : '';
  const canonical = url && !robots && `${url}/${file.replace(/index\.html$/, '')}`;
  const app = file === 'index.html' && { '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Stillnotes', applicationCategory: 'BrowserApplication', operatingSystem: 'Chrome', description, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' }, ...(url && { url: url + '/' }) };
  const body = fs.readFileSync(at('site/pages', file), 'utf8').replace('{{GUIDES}}', guides);
  fs.writeFileSync(at('public', file), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${robots ? `<meta name="robots" content="${robots}"><meta name="referrer" content="no-referrer">` : ''}${canonical ? `<link rel="canonical" href="${canonical}"><meta property="og:url" content="${canonical}">` : ''}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="website">${url ? `<meta property="og:image" content="${url}/img/board-person.jpg"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="icon" href="${up}icon.png"><link rel="stylesheet" href="${up}style.css">
${app ? `<script type="application/ld+json">${JSON.stringify(app)}</script>` : ''}
<script src="${up}config.js" defer></script><script src="${up}app.js" defer></script>
</head>
<body>
<header class="site-head"><div class="wrap"><a class="brand" href="${up || './'}"><img src="${up}icon.png" alt="" width="30" height="30">Stillnotes</a>
<nav aria-label="Main"><a href="${up || './'}#features">Features</a><a href="${up || './'}#pricing" data-cloud hidden>Pricing</a><a href="${up}guides/">Guides</a><a href="${up}account.html" data-cloud hidden>Sign in</a><a class="btn" href="${up}stillnotes.zip" download>Download</a></nav></div></header>
<main>
${body}</main>
<footer class="site-foot"><div class="wrap"><span>Stillnotes is independent and not affiliated with YouTube or Google.</span><nav aria-label="Footer"><a href="${up}guides/">Guides</a><a href="${up}privacy.html">Privacy</a><a href="https://github.com/gautamproduct/stillnotes">GitHub</a></nav></div></footer>
</body>
</html>
`);
}
for (const f of fs.readdirSync(at('site'))) if (/\.(js|css|png)$/.test(f)) fs.copyFileSync(at('site', f), at('public', f));
fs.cpSync(at('site/img'), at('public/img'), { recursive: true });
fs.copyFileSync(at('extension/config.js'), at('public/config.js'));
fs.writeFileSync(at('public/robots.txt'), `User-agent: *\nAllow: /\n${url ? `Sitemap: ${url}/sitemap.xml\n` : ''}`);
if (url) fs.writeFileSync(at('public/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(pages).filter(([, p]) => !p[2]).map(([f]) => `<url><loc>${url}/${f.replace(/index\.html$/, '')}</loc></url>`).join('\n')}\n</urlset>\n`);

const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(at(dir), { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) walk(dir + '/' + e.name);
    else files.push({ name: `${dir}/${e.name}`.replace(/^extension/, 'stillnotes'), data: new Uint8Array(fs.readFileSync(at(dir, e.name))) });
  }
})('extension');
Exporter.zip(files).arrayBuffer().then((b) => {
  fs.writeFileSync(at('public/stillnotes.zip'), Buffer.from(b));
  console.log(`Built ${Object.keys(pages).length} pages${url ? ' for ' + url : ' (set SITE_URL for canonical links and a sitemap)'}`);
});

// Chrome Web Store package: same files, at the top level of the ZIP.
const { version } = require('./extension/manifest.json');
fs.mkdirSync(at('store'), { recursive: true });
Exporter.zip(files.map((f) => ({ ...f, name: f.name.replace(/^stillnotes\//, '') }))).arrayBuffer()
  .then((b) => fs.writeFileSync(at('store', `stillnotes-${version}.zip`), Buffer.from(b)));
