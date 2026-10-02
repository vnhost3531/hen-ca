// Minimal static server used to smoke-test the exported web build locally.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = process.argv[2] ?? path.join(__dirname, '..', 'dist');
const port = Number(process.argv[3] ?? 4180);
const host = process.argv[4] ?? '0.0.0.0';
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

http.createServer((request, response) => {
  const urlPath = decodeURIComponent((request.url ?? '/').split('?')[0]);
  let file = path.join(root, urlPath);
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  response.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
  fs.createReadStream(file).pipe(response);
}).listen(port, host, () => console.log(`serving ${root} on http://${host}:${port}`));
