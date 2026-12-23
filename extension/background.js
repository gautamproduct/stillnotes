// The only writer of captures, so simultaneous saves can't overwrite each other.
// Notes live in "v:<videoId>", each picture in "i:<frameId>", so typing never rewrites images.
let queue = Promise.resolve();
const locked = (fn) => {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
};
const db = chrome.storage.local;

async function handle(msg) {
  const key = 'v:' + msg.videoId;
  const doc = (await db.get(key))[key] || { videoId: msg.videoId, title: msg.title || msg.videoId, notebook: '', frames: [] };
  const write = {}, drop = [];
  let result = { ok: true };

  if (msg.type === 'add') {
    if (msg.title) doc.title = msg.title;
    const old = msg.replace && doc.frames.find((f) => f.id === msg.replace);
    const dup = !msg.frame.auto && doc.frames.find((f) => !f.auto && Math.abs(f.time - msg.frame.time) < 0.5);
    const wiped = msg.erased && doc.frames.find((f) => f.id === msg.erased);
    if (wiped) wiped.erased = true;
    if (old) {
      old.sig = msg.frame.sig;
      old.rev = (old.rev || 0) + 1;
      write['i:' + old.id] = msg.image;
      result.id = old.id;
    } else if (dup) {
      result = { ok: true, duplicate: true, id: dup.id };
    } else {
      const frame = { id: crypto.randomUUID(), note: '', label: '', ...msg.frame };
      doc.frames.push(frame);
      doc.frames.sort((a, b) => a.time - b.time);
      write['i:' + frame.id] = msg.image;
      result.id = frame.id;
    }
  } else if (msg.type === 'edit') {
    const f = doc.frames.find((x) => x.id === msg.id);
    if (f) Object.assign(f, msg.patch);
  } else if (msg.type === 'notebook') {
    doc.notebook = msg.notebook;
  } else if (msg.type === 'remove') {
    doc.frames = doc.frames.filter((x) => x.id !== msg.id);
    drop.push('i:' + msg.id);
  } else if (msg.type === 'removeDoc') {
    drop.push(...doc.frames.map((f) => 'i:' + f.id));
    doc.frames = [];
  } else if (msg.type === 'import') {
    if (doc.frames.length) return { ok: true, skipped: true };
    doc.title = msg.doc.title;
    doc.notebook = msg.doc.notebook;
    doc.frames = msg.doc.frames.map(({ image, ...f }) => { write['i:' + f.id] = image; return f; });
  }

  doc.updated = Date.now();
  if (doc.frames.length) write[key] = doc;
  else drop.push(key);
  if (Object.keys(write).length) await db.set(write);
  if (drop.length) await db.remove(drop);
  return result;
}

// Live streams: the video element counts from wherever the browser joined, so ask YouTube's player for the stream's own clock.
const liveOffset = (tabId) => chrome.scripting.executeScript({
  target: { tabId }, world: 'MAIN',
  func: () => document.getElementById('movie_player').getCurrentTime() - document.querySelector('#movie_player video').currentTime,
}).then(([r]) => r.result || 0);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'liveOffset') {
    liveOffset(sender.tab.id).then(reply, () => reply(0));
    return true;
  }
  if (!['add', 'edit', 'notebook', 'remove', 'removeDoc', 'import'].includes(msg.type)) return;
  locked(() => handle(msg)).then(reply, (e) => reply({ ok: false, error: String(e) }));
  return true;
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'capture') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab) chrome.tabs.sendMessage(tab.id, { type: 'capture' }).catch(() => {});
});

chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true });

// Tabs that were already open before install need the content script added.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: 'https://www.youtube.com/*' })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['detect.js', 'content.js'] }).catch(() => {});
  }
});
