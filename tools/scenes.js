const http = require('http'), fs = require('fs'), path = require('path');
http.createServer((q, s) => {
  const m = q.method === 'POST' && q.url.match(/^\/save\/([a-z-]+)$/);
  if (m) return q.pipe(fs.createWriteStream(path.join(__dirname, '../site/img', m[1] + '.jpg'))).on('finish', () => s.end('ok'));
  s.setHeader('content-type', 'text/html'); s.end(fs.readFileSync(path.join(__dirname, 'scenes.html')));
}).listen(8792, '127.0.0.1');
