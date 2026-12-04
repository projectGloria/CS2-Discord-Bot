// Runs the relay on Cloudflare Workers, which allow no other exports in this file.
import { relay, type Env } from './relay.ts';

export default { fetch: (request: Request, env: Env) => relay(request, env) };
