// node test/e2e-cloud.js: accounts, limits, cloud library, sharing and billing, through the real pages.
// Runs the server and the panel locally, with a stand-in for Razorpay. Run `node build.js` first.
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn } = require('child_process');
const { launch, sleep, check, done } = require('./cdp');
const API = 'http://localhost:18801', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'));
fs.cpSync(path.join(__dirname, '../public'), tmp + '/site', { recursive: true });
fs.writeFileSync(tmp + '/site/config.js', `globalThis.STILLNOTES = { API_URL: '${API}', SITE_URL: '${API}' };`);
const sent = [];
const pay = http.createServer((q, s) => { let d = ''; q.on('data', (c) => (d += c)).on('end', () => { sent.push([q.url, JSON.parse(d)]); s.end(JSON.stringify({ id: 'sub_e2e', short_url: API + '/guides/' })); }); }).listen(18803);
const node = (file, env) => spawn(process.execPath, [path.join(__dirname, file)], { env: { PATH: process.env.PATH, ...env }, stdio: 'ignore' });
const kids = [
  node('../server/server.js', { PORT: 18801, DB_PATH: tmp + '/e2e.db', SITE_DIR: tmp + '/site', RAZORPAY_API: 'http://localhost:18803', RAZORPAY_KEY_ID: 'k', RAZORPAY_KEY_SECRET: 's', RAZORPAY_WEBHOOK_SECRET: 'w', RAZORPAY_PLAN_MONTHLY: 'pm', RAZORPAY_PLAN_YEARLY: 'py' }),
  node('harness.js', { PORT: 18802, API_URL: API }),
];
const email = 'qa@example.test', secret = crypto.randomUUID();
const fill = (form) => `(() => { const f = ${form}; f.email.value = '${email}'; f.password.value = '${secret}'; })()`;
const click = (sel, text) => `[...document.querySelectorAll('${sel}')].find((b) => b.textContent === '${text}').click(); 1`;

(async () => {
  for (let i = 0; i < 40; i++) { if (await fetch(API + '/robots.txt').then((r) => r.ok, () => false) && await fetch('http://localhost:18802/watch').then((r) => r.ok, () => false)) break; await sleep(250); }
  const b = await launch(9342);
  try {
    // --- website: sign up on the free plan ---
    const acct = await b.attach((await b.list()).find((t) => t.type === 'page'));
    await acct.goto(API + '/');
    check('pricing and sign-in appear when accounts are on', await acct.until("document.getElementById('pricing') && !document.getElementById('pricing').hidden && !document.querySelector('nav a[href=\"account.html\"]').hidden"));
    await acct.goto(API + '/account.html');
    await acct.until("document.getElementById('login') && !document.getElementById('login').hidden");
    await acct.ev(fill("document.getElementById('login')") + "; document.querySelector('#login button[value=signup]').click(); 1");
    const who = () => acct.ev("document.getElementById('who').textContent");
    check('create account on the website', await acct.until("!document.getElementById('in').hidden && document.getElementById('who').textContent.includes('Free, 5 exports')"), await who());

    // --- panel: capture, then the free plan's limits ---
    const tab = await b.open('http://localhost:18802/watch?v=test123');
    const P = "document.getElementById('panel').contentDocument", status = () => tab.ev(`${P}.getElementById('status').textContent`);
    await tab.until(`${P}?.getElementById('capture') && document.querySelector('video').videoWidth > 0`);
    await tab.ev(`document.getElementById('panel').contentWindow.confirm = () => true; ${P}.getElementById('capture').click(); 1`);
    check('panel captures a frame', await tab.until("data['v:test123']?.frames.length === 1"));
    await tab.ev(`${P}.querySelector('[data-kind=pdf]').click(); 1`);
    check('export asks a signed-out user to sign in', await tab.until(`${P}.getElementById('status').textContent === 'Sign in to export.' && !${P}.getElementById('more').hidden`, 5000), await status());
    await tab.ev(fill(`${P}.getElementById('login')`) + `; ${P}.querySelector('#login button[value=login]').click(); 1`);
    check('sign in from the panel', await tab.until(`${P}.getElementById('who').textContent.includes('Free')`), await tab.ev(`${P}.getElementById('who').textContent`));
    await tab.ev(`${P}.getElementById('tab-now').click(); ${P}.querySelector('[data-kind=pdf]').click(); 1`);
    check('free user can export a PDF', await tab.until(`${P}.getElementById('status').textContent.startsWith('Exported')`, 20000), await status());
    await tab.ev(`${P}.getElementById('tab-more').click(); 1`);
    check('the export is counted against the month', await tab.until(`${P}.getElementById('who').textContent.includes('4 exports left')`), await tab.ev(`${P}.getElementById('who').textContent`));
    await tab.ev(`${P}.getElementById('tab-now').click(); const n = ${P}.getElementById('notebook'); n.value = 'Physics'; n.dispatchEvent(new Event('change')); 1`);
    await tab.until("data['v:test123']?.notebook === 'Physics'");
    await tab.ev(`${P}.getElementById('save-cloud').click(); 1`);
    check('free user is told the cloud needs Pro', await tab.until(`${P}.getElementById('status').textContent === 'The cloud library is part of Pro.'`, 6000), await status());

    // --- upgrade through checkout and the payment webhook ---
    await acct.ev("document.getElementById('monthly').click(); 1");
    check('Pro button goes to checkout with the monthly plan', await acct.until("location.pathname === '/guides/'") && sent[0]?.[1].plan_id === 'pm', sent[0]?.[1].plan_id);
    const raw = JSON.stringify({ event: 'subscription.charged', payload: { subscription: { entity: { id: 'sub_e2e', status: 'active', current_end: Math.floor(Date.now() / 1000) + 864000, notes: sent[0][1].notes } } } });
    await fetch(API + '/api/billing/webhook', { method: 'POST', body: raw, headers: { 'x-razorpay-signature': crypto.createHmac('sha256', 'w').update(raw).digest('hex') } });
    await acct.goto(API + '/account.html');
    check('account shows Pro after payment', await acct.until("document.getElementById('who')?.textContent.includes('Pro until') && document.getElementById('buy').hidden && !document.getElementById('cancel').hidden"), await who());

    // --- cloud library and sharing ---
    await tab.ev(`${P}.getElementById('save-cloud').click(); 1`);
    check('Pro user saves notes to the cloud', await tab.until(`${P}.getElementById('status').textContent === 'Saved to your cloud library.'`, 15000), await status());
    await acct.goto(API + '/account.html');
    const row = await acct.until("document.querySelector('#docs .doc')?.textContent");
    check('website lists the saved notes under their notebook', row && row.includes('1 frames') && await acct.ev("document.querySelector('#docs h3')?.textContent === 'Physics'"), row);
    await acct.send('Page.bringToFront'); // a background tab does not load pictures
    await acct.ev(click('#docs button', 'View'));
    check('website shows the saved frames', await acct.until("document.querySelector('#view .frame img')?.naturalWidth > 0"));
    await acct.ev(click('#docs button', 'Create share link'));
    const link = await acct.until("document.querySelector('#docs .doc a')?.href");
    check('share link is created', link && link.includes('/shared.html?t='), link);
    const shared = await b.open(link);
    check('share link opens without signing in', await shared.until("document.querySelector('#view .frame img')?.naturalWidth > 0 && document.getElementById('title').textContent !== 'Loading…'"), await shared.ev("document.getElementById('title').textContent"));
    await acct.ev(click('#docs button', 'Stop sharing'));
    await acct.until("!document.querySelector('#docs .doc a')");
    await shared.goto(link);
    check('stopping the share kills the link', await shared.until("document.getElementById('title')?.textContent === 'This link is no longer shared.'"), await shared.ev("document.getElementById('title')?.textContent"));

    // --- another browser: pull the notes back down ---
    await tab.ev(`${P}.getElementById('tab-lib').click(); 1`);
    await tab.until(`!!${P}.querySelector('.entry .quiet')`);
    await tab.ev(`${P}.querySelector('.entry .quiet').click(); 1`);
    await tab.until("!data['v:test123']");
    await tab.ev(`${P}.getElementById('pull').click(); 1`);
    check('"Get my cloud notes" restores frames and pictures', await tab.until("data['v:test123']?.frames.length === 1 && !!data['i:' + data['v:test123'].frames[0].id]"), await status());
    await tab.ev(`${P}.getElementById('tab-more').click(); 1`);
    await tab.until(`!${P}.getElementById('account').hidden`);
    await tab.ev(`${P}.getElementById('logout').click(); 1`);
    check('sign out from the panel', await tab.until(`!${P}.getElementById('login').hidden && !data.token`));

    // --- cancel, delete, and make sure the account is gone ---
    await acct.ev("window.confirm = () => true; document.getElementById('cancel').click(); 1");
    check('cancel keeps Pro until the paid period ends', await acct.until("document.getElementById('cancel').hidden && document.getElementById('who').textContent.includes('Pro until') && !document.getElementById('who').textContent.includes('renews')") && sent[1]?.[0].includes('/cancel'), await who());
    await acct.ev(click('#docs button', 'Delete'));
    check('delete notes from the cloud', await acct.until("document.getElementById('docs').textContent.includes('Empty for now')"));
    await acct.ev("document.getElementById('erase').click(); 1");
    await acct.until("!document.getElementById('login').hidden");
    await acct.ev(fill("document.getElementById('login')") + "; document.querySelector('#login button[value=login]').click(); 1");
    check('deleted account can no longer sign in', await acct.until("document.getElementById('status').textContent === 'Wrong email or password.'"), await acct.ev("document.getElementById('status').textContent"));
    check('no script errors on any page', !acct.errors.length && !tab.errors.length && !shared.errors.length, [...acct.errors, ...tab.errors, ...shared.errors].join(' | '));
  } finally { b.close(); kids.forEach((k) => k.kill()); pay.close(); done(); setTimeout(() => process.exit(), 300); }
})().catch((e) => { console.error(e); kids.forEach((k) => k.kill()); process.exit(1); });
