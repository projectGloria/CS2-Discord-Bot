// Builds the webpage into dist/. Usage: npm run build:web, with FACEIT_CLIENT_KEY set.
import { execFileSync } from 'node:child_process';
import { cp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
export const DIST = join(ROOT, 'dist');

/** Everything in the page is public, including the key. */
export async function buildWeb(faceitKey: string, faceitUrl: string): Promise<void> {
  await rm(DIST, { recursive: true, force: true });
  const tsc = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  execFileSync(process.execPath, [tsc, '-p', join(ROOT, 'web')], { stdio: 'inherit' });
  for (const name of ['style.css', 'icon.svg', 'background.jpg']) await cp(join(ROOT, 'web', name), join(DIST, name));
  for (const name of ['maps', 'levels', 'links']) {
    await cp(join(ROOT, 'assets', name), join(DIST, 'assets', name), { recursive: true });
  }
  const page = await readFile(join(ROOT, 'web', 'index.html'), 'utf8');
  await writeFile(
    join(DIST, 'index.html'),
    page.replace('{{FACEIT_KEY}}', faceitKey).replace('{{FACEIT_URL}}', faceitUrl),
  );
}

if (import.meta.main) {
  // Never falls back to FACEIT_API_KEY: that one is the bot's private key.
  const key = process.env.FACEIT_CLIENT_KEY?.trim() ?? '';
  if (!/^[\w-]+$/.test(key)) {
    console.error('Set FACEIT_CLIENT_KEY to a client-side FACEIT API key. See "Webpage" in README.md.');
    process.exit(1);
  }
  if (key === process.env.FACEIT_API_KEY) {
    console.error("FACEIT_CLIENT_KEY is the bot's private key. Create a separate client-side key.");
    process.exit(1);
  }
  await buildWeb(key, 'https://open.faceit.com/data/v4');
  console.log('Built the webpage in dist/.');
}
