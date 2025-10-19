const http = require('http');

const PORT = process.env.PORT || 7000;

const manifest = {
  id: 'org.tb7.stremio.test-standalone',
  version: '0.0.1',
  name: 'TB7 (standalone manifest)',
  description: 'Lightweight manifest for testing stremio-tbseven',
  resources: ['catalog', 'stream'],
  types: ['movie', 'series'],
  catalogs: [{ type: 'movie', id: 'tb7-search', name: 'TB7 Search (test)' }],
};

const server = http.createServer((req, res) => {
  if (req.url === '/manifest.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(manifest));
    return;
  }

  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  // simple api placeholder
  if (req.url.startsWith('/api')) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true, message: 'placeholder api for testing manifest' }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Standalone manifest server listening on http://localhost:${PORT}`);
  console.log(`Manifest: http://localhost:${PORT}/manifest.json`);
});
