import app from './discord-app.json' with { type: 'json' };
import { handleRequest, handleSchedule, type Env } from './bot.ts';
import type { PresenceNamespace } from './presence.ts';

export { Presence } from './presence.ts';

/** Discord finds emojis by ID. Leaving out the name saves characters, which are limited per message. */
const icons = new Map(Object.entries(app.emojis).map(([name, id]) => [name, `<:_:${id}>`]));

async function keepOnline(presence: PresenceNamespace): Promise<void> {
  try {
    await presence.get(presence.idFromName('main')).fetch('https://presence/');
  } catch (error) {
    // Commands and Elo checks work without it.
    console.error('Could not keep the bot online:', error);
  }
}

/** What Cloudflare runs. */
export default {
  fetch: (request: Request, env: Env, context: { waitUntil(work: Promise<void>): void }) =>
    handleRequest(request, env, { publicKey: app.publicKey, icons }, (work) => context.waitUntil(work)),
  scheduled: async (_event: unknown, env: Env & { PRESENCE: PresenceNamespace }) => {
    await keepOnline(env.PRESENCE);
    await handleSchedule(env);
  },
};
