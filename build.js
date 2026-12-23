// node build.js: assembles the website and the extension download into public/.
const fs = require('fs'), path = require('path');
const at = (...p) => path.join(__dirname, ...p);
require('./extension/config.js');
require('./extension/export.js');
const url = (process.env.SITE_URL || STILLNOTES.SITE_URL || '').replace(/\/$/, '');

const pages = {
  'index.html': ['Stillnotes: turn YouTube lectures into exam notes', 'Free Chrome extension that saves every slide from a YouTube lecture as you watch, keeps your notes under each one, and exports a clean PDF.'],
  'guides/index.html': ['Guides to learning from video | Stillnotes', 'Short, practical guides to taking notes from video lectures and tutorials.'],
  'guides/youtube-video-to-pdf.html': ['How to turn a YouTube video into a PDF of notes | Stillnotes', 'Save the slides from a YouTube lecture, add your own notes, and export one PDF with clickable timestamps. Free, step by step.'],
  'guides/screenshot-youtube-video.html': ['How to screenshot a YouTube video without the controls | Stillnotes', 'Four ways to take a clean, full-quality screenshot of a YouTube video, with no progress bar or overlay, and when to use each.'],
  'guides/youtube-lecture-notes.html': ['How to take notes from YouTube lectures | Stillnotes', 'A practical routine for taking notes from YouTube lectures without pausing every minute: capture slides, write the meaning, export.'],
  'guides/save-slides-from-youtube-lecture.html': ['How to save the slides from a YouTube lecture | Stillnotes', 'Collect every slide from a lecture video once, in order, even with the lecturer in front, and turn them into one PDF.'],
  'guides/revise-from-recorded-lectures.html': ['Revising for an exam from recorded lectures | Stillnotes', 'A revision plan for recorded lectures: one PDF per lecture, labels for what matters, and self-testing from the slides.'],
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
const guideList = Object.entries(pages).filter(([f]) => /^guides\/(?!index)/.test(f)).map(([f, [t, d]]) => ({ f, href: path.basename(f), name: t.split(' | ')[0], d }));
const guides = guideList.map((g) => `<a href="${g.href}"><b>${esc(g.name)}</b><br>${esc(g.d)}</a>`).join('');
const today = new Date().toISOString().slice(0, 10), ld = (o) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...o }).replace(/</g, '\\u003c')}</script>`;
const text = (h) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

for (const [file, [title, description, robots]] of Object.entries(pages)) {
  const up = file.includes('/') ? '../' : '';
  const canonical = url && !robots && `${url}/${file.replace(/index\.html$/, '')}`;
  const guide = guideList.find((g) => g.f === file), at0 = guideList.indexOf(guide);
  // Every guide ends with links to the next three, so no page is a dead end.
  const more = guide ? `<aside class="wrap prose more"><h2>Keep reading</h2><div class="guide-list">${[1, 2, 3].map((n) => guideList[(at0 + n) % guideList.length]).map((g) => `<a href="${g.href}"><b>${esc(g.name)}</b><br>${esc(g.d)}</a>`).join('')}</div></aside>` : '';
  const body = fs.readFileSync(at('site/pages', file), 'utf8').replace('{{GUIDES}}', guides).replace('{{TOP_GUIDES}}', guideList.slice(0, 4).map((g) => `<a href="guides/${g.href}"><b>${esc(g.name)}</b><span>${esc(g.d)}</span></a>`).join('')) + more;
  const data = [];
  if (file === 'index.html') {
    data.push(ld({ '@type': 'SoftwareApplication', name: 'Stillnotes', applicationCategory: 'EducationalApplication', applicationSubCategory: 'Chrome extension', operatingSystem: 'Chrome 116 or later', softwareVersion: require('./extension/manifest.json').version, description, isAccessibleForFree: true, offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' }, featureList: ['Capture frames from YouTube videos', 'Automatic slide capture', 'Notes and labels under each frame', 'Clickable timestamps', 'Export to PDF, Notion, Obsidian and Markdown'], ...(url && { url: url + '/', downloadUrl: url + '/stillnotes.zip', image: url + '/img/board-person.jpg', screenshot: url + '/img/board.jpg' }) }));
    data.push(ld({ '@type': 'WebSite', name: 'Stillnotes', ...(url && { url: url + '/' }) }));
    const faq = [...body.matchAll(/<details(?: data-local)?>\s*<summary>(.*?)<\/summary>(.*?)<\/details>/gs)].map((m) => ({ '@type': 'Question', name: text(m[1]), acceptedAnswer: { '@type': 'Answer', text: text(m[2]) } }));
    if (faq.length) data.push(ld({ '@type': 'FAQPage', mainEntity: faq }));
  }
  if (guide) data.push(ld({ '@type': 'Article', headline: guide.name, description, dateModified: today, author: { '@type': 'Organization', name: 'Stillnotes' }, publisher: { '@type': 'Organization', name: 'Stillnotes', ...(url && { logo: { '@type': 'ImageObject', url: url + '/icon.png' } }) }, ...(url && { mainEntityOfPage: canonical, image: url + '/img/board-person.jpg' }) }));
  if (!robots && !data.length) data.push(ld({ '@type': 'WebPage', name: title, description, ...(url && { url: canonical }) }));
  if (url && file.startsWith('guides/')) data.push(ld({ '@type': 'BreadcrumbList', itemListElement: [['Stillnotes', url + '/'], ['Guides', url + '/guides/'], ...(guide ? [[guide.name, canonical]] : [])].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })) }));
  fs.writeFileSync(at('public', file), `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${robots ? `<meta name="robots" content="${robots}"><meta name="referrer" content="no-referrer">` : ''}${canonical ? `<link rel="canonical" href="${canonical}"><meta property="og:url" content="${canonical}">` : ''}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:type" content="${guide ? 'article' : 'website'}"><meta property="og:site_name" content="Stillnotes">${url ? `<meta property="og:image" content="${url}/img/board-person.jpg"><meta property="og:image:alt" content="A lecture slide saved by Stillnotes with a note under it"><meta name="twitter:card" content="summary_large_image">` : ''}
<link rel="icon" href="${up}icon.png"><link rel="stylesheet" href="${up}style.css">
${data.join('\n')}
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
if (url) fs.writeFileSync(at('public/sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.entries(pages).filter(([, p]) => !p[2]).map(([f]) => `<url><loc>${url}/${f.replace(/index\.html$/, '')}</loc><lastmod>${today}</lastmod></url>`).join('\n')}\n</urlset>\n`);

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
