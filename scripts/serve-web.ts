// Runs the webpage on this computer only. Usage: npm run web
// Requests to FACEIT go through the relay, as they do online, but the relay runs here too.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, sep } from 'node:path';
import { PAGE_ORIGIN, relay } from '../relay/relay.ts';
import { buildWeb, DIST } from './build-web.ts';

const PORT = 4173;
const API = '/faceit-api';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const key = process.env.FACEIT_API_KEY;
if (!key) {
  console.error('Set FACEIT_API_KEY in .env first. See README.md.');
  process.exit(1);
}
await buildWeb(API);

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://localhost');
  const forFaceit = url.pathname.startsWith(`${API}/`);
  try {
    if (forFaceit) {
      const path = `${url.pathname.slice(API.length)}${url.search}`;
      const asked = new Request(`http://localhost${path}`, { headers: { Origin: PAGE_ORIGIN } });
      const answer = await relay(asked, { FACEIT_API_KEY: key });
      response.writeHead(answer.status, { 'Content-Type': 'application/json' }).end(await answer.text());
      return;
    }
    const file = join(DIST, url.pathname === '/' ? 'index.html' : url.pathname);
    if (!file.startsWith(DIST + sep)) throw new Error('Outside dist/');
    const content = await readFile(file);
    response.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(content);
  } catch {
    response.writeHead(forFaceit ? 502 : 404).end();
  }
});
server.listen(PORT, 'localhost', () => console.log(`Open http://localhost:${PORT}. Press Ctrl+C to stop.`));
