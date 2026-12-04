// Tells Discord about /faceit, uploads new icons, and saves what the bot needs to know in src/discord-app.json.
// Usage: npm run setup. To also tell Discord where the bot is: npm run setup -- https://<address>
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, parse } from 'node:path';
import { command } from '../src/command.ts';

const ROOT = join(import.meta.dirname, '..');
const { DISCORD_TOKEN, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !DISCORD_GUILD_ID) {
  console.error('Set DISCORD_TOKEN and DISCORD_GUILD_ID in .env. See README.md for where to find them.');
  process.exit(1);
}

async function discord<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: { Authorization: `Bot ${DISCORD_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 429) {
    const { retry_after } = (await response.json()) as { retry_after: number };
    await new Promise((resolve) => setTimeout(resolve, retry_after * 1000 + 100));
    return discord(method, path, body);
  }
  if (!response.ok) throw new Error(`Discord returned HTTP ${response.status} to ${method} ${path}: ${await response.text()}`);
  return (await response.json()) as T;
}

const app = await discord<{ id: string; name: string; verify_key: string }>('GET', '/applications/@me');
await discord('PUT', `/applications/${app.id}/guilds/${DISCORD_GUILD_ID}/commands`, [command]);
console.log(`Registered /${command.name} for ${app.name}.`);

const uploaded = await discord<{ items: { id: string; name: string }[] }>('GET', `/applications/${app.id}/emojis`);
const known = new Map(uploaded.items.map(({ name, id }) => [name, id]));
const emojis: Record<string, string> = {};
for (const folder of ['maps', 'score', 'levels', 'elo']) {
  for (const file of await readdir(join(ROOT, 'assets', folder))) {
    const { name, ext } = parse(file);
    if (ext !== '.png') continue;
    let id = known.get(name);
    if (!id) {
      const image = `data:image/png;base64,${await readFile(join(ROOT, 'assets', folder, file), 'base64')}`;
      ({ id } = await discord<{ id: string }>('POST', `/applications/${app.id}/emojis`, { name, image }));
      console.log(`Uploaded ${name}.`);
    }
    emojis[name] = id;
  }
}
const details = { publicKey: app.verify_key, emojis };
await writeFile(join(ROOT, 'src', 'discord-app.json'), `${JSON.stringify(details, undefined, 2)}\n`);
console.log(`Saved ${Object.keys(emojis).length} icons. Run "npm run deploy" if any are new.`);

const address = process.argv[2];
if (address) {
  // Discord first checks that the bot answers there.
  await discord('PATCH', '/applications/@me', { interactions_endpoint_url: address });
  console.log(`Discord now sends commands to ${address}`);
}
