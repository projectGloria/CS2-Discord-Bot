// Passes the webpage's requests on to FACEIT and adds the key, which stays secret here.

const FACEIT_URL = 'https://open.faceit.com/data/v4';
/** The only website that may use this. */
export const PAGE_ORIGIN = 'https://projectgloria.github.io';
/** Only what the webpage asks for. */
const ALLOWED_PATHS = [
  /^\/players$/,
  /^\/players\/[\w-]+$/,
  /^\/players\/[\w-]+\/history$/,
  /^\/players\/[\w-]+\/games\/cs2\/stats$/,
  /^\/search\/players$/,
  /^\/matches\/[\w-]+$/,
  /^\/matches\/[\w-]+\/stats$/,
];

export interface Env {
  FACEIT_API_KEY: string;
  /** Counts requests per visitor. See wrangler.jsonc. */
  VISITOR_LIMIT?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

export async function relay(request: Request, env: Env, fetchFn: typeof fetch = fetch): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const answer = (status: number, body: BodyInit | null = null) =>
    new Response(body, {
      status,
      headers: { 'Access-Control-Allow-Origin': PAGE_ORIGIN, 'Content-Type': 'application/json', Vary: 'Origin' },
    });

  if (request.headers.get('Origin') !== PAGE_ORIGIN) return answer(403);
  if (request.method !== 'GET') return answer(405);
  if (!ALLOWED_PATHS.some((path) => path.test(pathname))) return answer(404);
  const visitor = request.headers.get('CF-Connecting-IP') ?? '';
  if (env.VISITOR_LIMIT && !(await env.VISITOR_LIMIT.limit({ key: visitor })).success) return answer(429);

  try {
    const response = await fetchFn(`${FACEIT_URL}${pathname}${search}`, {
      headers: { Authorization: `Bearer ${env.FACEIT_API_KEY}`, Accept: 'application/json' },
    });
    return answer(response.status, response.body);
  } catch (error) {
    console.error(`FACEIT request failed: ${pathname}`, error);
    return answer(502);
  }
}
