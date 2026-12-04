import type { Icons } from './card.ts';
import { execute, suggestions } from './command.ts';
import { isSigned, Reply, type Interaction } from './discord.ts';
import { Faceit } from './faceit.ts';
import { Store, type Database } from './store.ts';
import { checkElo } from './tracker.ts';

/** Cloudflare's own `fetch` only works when called by itself, not as part of an object. */
const realFetch: typeof fetch = (input, init) => fetch(input, init);

const MINUTE = 60_000;
/** Must match the cron schedule in wrangler.jsonc. */
const CHECK_INTERVAL = 5 * MINUTE;
/** Cloudflare's free plan allows 50 requests per run, and 10 ms of processing. */
const PLAYERS_PER_CHECK = 25;

export interface Env {
  DB: Database;
  FACEIT_API_KEY: string;
}

/** What the bot knows about its Discord application. */
export interface App {
  publicKey: string;
  icons: Icons;
}

/** Work that continues after the response was sent. */
type Background = (work: Promise<void>) => void;

const services = (env: Env, fetchFn: typeof fetch) => ({
  faceit: new Faceit(env.FACEIT_API_KEY, fetchFn),
  store: new Store(env.DB, 3 * CHECK_INTERVAL),
});

/** Answers a request from Discord. It must get a response within 3 seconds. */
export async function handleRequest(
  request: Request,
  env: Env,
  app: App,
  background: Background,
  fetchFn: typeof fetch = realFetch,
): Promise<Response> {
  if (request.method !== 'POST') return new Response('This address is for Discord only.', { status: 405 });
  const body = await request.text();
  if (!(await isSigned(request, body, app.publicKey))) return new Response('Bad signature', { status: 401 });

  const interaction = JSON.parse(body) as Interaction;
  const { faceit, store } = services(env, fetchFn);
  switch (interaction.type) {
    case 1:
      return Response.json({ type: 1 });
    case 2:
      background(
        execute(interaction, new Reply(interaction, fetchFn), faceit, store, app.icons).catch((error) =>
          console.error('Could not answer a command:', error),
        ),
      );
      // Shows that the bot is thinking.
      return Response.json({ type: 5 });
    case 4:
      return Response.json({ type: 8, data: { choices: await suggestions(interaction, store) } });
    default:
      return new Response('Unknown interaction', { status: 400 });
  }
}

export async function handleSchedule(env: Env, fetchFn: typeof fetch = realFetch): Promise<void> {
  const { faceit, store } = services(env, fetchFn);
  await checkElo(faceit, store, PLAYERS_PER_CHECK);
}
