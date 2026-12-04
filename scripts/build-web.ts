// Builds the webpage into dist/. Usage: npm run build:web, with FACEIT_RELAY_URL set.
import { execFileSync } from 'node:child_process';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
export const DIST = join(ROOT, 'dist');

/** Everything in the page is public, so it has no key. `faceitUrl` is the relay that adds it. */
export async function buildWeb(faceitUrl: string): Promise<void> {
  await rm(DIST, { recursive: true, force: true });
  const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  execFileSync(process.execPath, [tsc, '-p', join(ROOT, 'web')], { stdio: 'inherit' });
  for (const name of ['style.css', 'icon.svg', 'background.jpg']) await cp(join(ROOT, 'web', name), join(DIST, name));
  for (const name of ['maps', 'levels', 'links']) {
    await cp(join(ROOT, 'assets', name), join(DIST, 'assets', name), { recursive: true });
  }
  const page = await readFile(join(ROOT, 'web', 'index.html'), 'utf8');
  await writeFile(join(DIST, 'index.html'), page.replace('{{FACEIT_URL}}', faceitUrl));
}

if (import.meta.main) {
  const url = process.env.FACEIT_RELAY_URL?.trim().replace(/\/+$/, '') ?? '';
  if (!/^https:\/\/[\w.-]+$/.test(url)) {
    console.error('Set FACEIT_RELAY_URL to the address of the relay. See "Webpage" in README.md.');
    process.exit(1);
  }
  await buildWeb(url);
  console.log('Built the webpage in dist/.');
}
