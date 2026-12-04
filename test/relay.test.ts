import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Faceit } from '../src/faceit.ts';
import { PAGE_ORIGIN, relay, type Env } from '../relay/relay.ts';

const env: Env = { FACEIT_API_KEY: 'secret' };
const ask = (path: string, origin = PAGE_ORIGIN, method = 'GET') =>
  new Request(`https://relay.test${path}`, { method, headers: { Origin: origin } });
const unused = async (): Promise<Response> => assert.fail('asked FACEIT');

test('the relay adds the key and passes on the answer', async () => {
  const faceit = async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(String(url), 'https://open.faceit.com/data/v4/players?nickname=a%26b');
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer secret');
    return Response.json({ player_id: 'a' }, { status: 404 });
  };
  const response = await relay(ask('/players?nickname=a%26b'), env, faceit);
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), PAGE_ORIGIN);
  assert.deepEqual(await response.json(), { player_id: 'a' });
});

test('the relay refuses other websites, methods and requests', async () => {
  assert.equal((await relay(ask('/players', 'https://evil.test'), env, unused)).status, 403);
  assert.equal((await relay(new Request('https://relay.test/players'), env, unused)).status, 403);
  assert.equal((await relay(ask('/players', PAGE_ORIGIN, 'POST'), env, unused)).status, 405);
  for (const path of ['/', '/hubs/a', '/players/a/hubs', '/players/../hubs/a', '/players/a%2F..%2Fb', '//evil.test/players']) {
    assert.equal((await relay(ask(path), env, unused)).status, 404, path);
  }
});

test('the relay stops a visitor who asks too much', async () => {
  const busy = { ...env, VISITOR_LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await relay(ask('/players'), busy, unused)).status, 429);
});

test('the relay allows every request the webpage makes', async () => {
  const asked: string[] = [];
  const throughRelay = async (url: string | URL | Request, init?: RequestInit) => {
    // With this header, browsers would ask for permission before every request.
    assert.equal(new Headers(init?.headers).has('Authorization'), false);
    const path = String(url).replace('https://relay.test', '');
    const response = await relay(ask(path), env, async () => Response.json({ nickname: 'A', games: { cs2: { faceit_elo: 1 } } }));
    assert.equal(response.status, 200, path);
    asked.push(path);
    return response;
  };
  const faceit = new Faceit('', throughRelay, 'https://relay.test');
  await faceit.playerByNickname('a');
  await faceit.playerById('a-1');
  await faceit.searchNicknames('a');
  await faceit.matches('a-1', 0, 1);
  await faceit.games('a-1', 0, 1);
  await faceit.matchDetails('1-a');
  assert.equal(asked.length, 7);
});
