import { join } from 'node:path';
import { Client, Events, GatewayIntentBits } from 'discord.js';
import { autocomplete, command, execute } from './command.ts';
import { Faceit } from './faceit.ts';
import { loadIcons, type Icons } from './icons.ts';
import { Store } from './store.ts';
import { runTracker } from './tracker.ts';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { DISCORD_TOKEN, DISCORD_GUILD_ID, FACEIT_API_KEY } = process.env;
if (!DISCORD_TOKEN || !DISCORD_GUILD_ID || !FACEIT_API_KEY) {
  const missing = Object.entries({ DISCORD_TOKEN, DISCORD_GUILD_ID, FACEIT_API_KEY })
    .filter(([, value]) => !value)
    .map(([name]) => name);
  fail(`Missing in .env: ${missing.join(', ')}. See README.md for where to find them.`);
}
const pollMinutes = Number(process.env.POLL_MINUTES || 5);
if (!(pollMinutes >= 1 && pollMinutes <= 60)) fail('POLL_MINUTES must be a number from 1 to 60.');
const interval = pollMinutes * 60_000;

const faceit = new Faceit(FACEIT_API_KEY);
const store = new Store(join(import.meta.dirname, '..', 'data', 'bot.db'), interval * 3);
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const stopping = new AbortController();
/** Uploading new icons can take a while, and replies wait for it. */
const icons = Promise.withResolvers<Icons>();
let tracking: Promise<void> | undefined;

async function shutdown(exitCode = 0): Promise<void> {
  if (stopping.signal.aborted) return;
  stopping.abort();
  await client.destroy();
  await tracking;
  store.close();
  process.exit(exitCode);
}

client.once(Events.ClientReady, async (ready) => {
  try {
    await ready.application.commands.set([command], DISCORD_GUILD_ID);
  } catch (error) {
    console.error('Could not register /faceit. Is the bot invited to the server in DISCORD_GUILD_ID?', error);
    await shutdown(1);
    return;
  }
  try {
    icons.resolve(await loadIcons(ready.application));
  } catch (error) {
    console.error('Could not load the icons, so replies will not have them:', error);
    icons.resolve(new Map());
  }
  console.log(`${ready.user.tag} is online. Checking Elo every ${pollMinutes} min. Press Ctrl+C to stop.`);
  tracking = runTracker(faceit, store, interval, stopping.signal);
  tracking.catch((error) => {
    console.error('Elo tracking stopped unexpectedly:', error);
    process.exit(1);
  });
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isAutocomplete()) await autocomplete(interaction, store);
    else if (interaction.isChatInputCommand()) await execute(interaction, faceit, store, icons.promise);
  } catch (error) {
    console.error('Could not answer an interaction:', error);
  }
});
client.on(Events.Error, (error) => console.error('Discord connection error:', error));

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

try {
  await client.login(DISCORD_TOKEN);
} catch (error) {
  fail(`Could not log in to Discord: ${error instanceof Error ? error.message : error}`);
}
