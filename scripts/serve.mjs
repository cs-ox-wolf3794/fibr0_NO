// Minimal static file server for local development and browser tests.
// Usage: node scripts/serve.mjs [port]   (default 4173)
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DEFAULT_PORT = 4173;

// Take the first value that is a usable port; ignore anything else (for example a
// pasted "# comment", which cmd.exe passes through as arguments).
function pickPort(...candidates) {
  for (const c of candidates) {
    if (c !== undefined && /^\d+$/.test(c) && Number(c) > 0 && Number(c) < 65536) return Number(c);
  }
  return DEFAULT_PORT;
}

const port = pickPort(process.argv[2], process.env.PORT);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let filePath = resolve(join(root, normalize(urlPath)));
    if (filePath !== root && !filePath.startsWith(root + sep)) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if ((await stat(filePath)).isDirectory()) filePath = join(filePath, 'index.html');
    const body = await readFile(filePath);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(filePath)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Stop the other server or run: node scripts/serve.mjs <other port>`);
  } else {
    console.error(err.message);
  }
  process.exit(1);
});

server.listen(port, () => console.log(`Vugge serving ${root} at http://localhost:${port}/`));
