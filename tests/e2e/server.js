// tests/e2e/server.js — serveur statique minimal (index.html, manifest, sw) pour les tests E2E
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const PORT = Number(process.argv[2] || 4173);
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/manifest.json': 'manifest.json', '/sw.js': 'sw.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript' };

http.createServer((req, res) => {
  const file = FILES[req.url.split('?')[0]];
  if (!file) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] });
  fs.createReadStream(path.join(ROOT, file)).pipe(res);
}).listen(PORT, '127.0.0.1');
