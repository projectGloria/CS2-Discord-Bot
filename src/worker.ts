import app from './discord-app.json' with { type: 'json' };
import { handleRequest, handleSchedule, type Env } from './bot.ts';

/** Discord finds emojis by ID. Leaving out the name saves characters, which are limited per message. */
const icons = new Map(Object.entries(app.emojis).map(([name, id]) => [name, `<:_:${id}>`]));

/** What Cloudflare runs. */
export default {
  fetch: (request: Request, env: Env, context: { waitUntil(work: Promise<void>): void }) =>
    handleRequest(request, env, { publicKey: app.publicKey, icons }, (work) => context.waitUntil(work)),
  scheduled: (_event: unknown, env: Env) => handleSchedule(env),
};
