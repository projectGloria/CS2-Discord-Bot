import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { handleRequest, handleSchedule, type Env } from '../src/bot.ts';
import { emptyDatabase } from './database.ts';

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const app = { publicKey: publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex'), icons: new Map() };

function signed(interaction: object, sentBody = JSON.stringify(interaction)): Request {
  const signature = sign(null, Buffer.from(`123${JSON.stringify(interaction)}`), privateKey).toString('hex');
  return new Request('https://bot.example', {
    method: 'POST',
    headers: { 'X-Signature-Ed25519': signature, 'X-Signature-Timestamp': '123' },
    body: sentBody,
  });
}

/** Stands in for FACEIT and Discord, and keeps what the bot sends to Discord. */
function setUp() {
  const env: Env = { DB: emptyDatabase(), FACEIT_API_KEY: 'key' };
  const sent: { method?: string; url: string; body?: any }[] = [];
  const work: Promise<void>[] = [];
  const fakeFetch = (async (url: string, init: RequestInit = {}) => {
    if (url.startsWith('https://discord.com/')) {
      sent.push({ method: init.method, url, body: init.body && JSON.parse(String(init.body)) });
      return new Response(init.method === 'DELETE' ? null : '{}', { status: init.method === 'DELETE' ? 204 : 200 });
    }
    const { pathname, searchParams } = new URL(url);
    if (pathname.endsWith('/history') || pathname.endsWith('/stats')) return Response.json({ items: [] });
    if (searchParams.get('nickname') === 'nobody') return new Response('', { status: 404 });
    return Response.json({ player_id: 'me', nickname: 'Nihil-', games: { cs2: { faceit_elo: 1010 } } });
  }) as typeof fetch;
  const send = async (request: Request) => {
    const response = await handleRequest(request, env, app, (w) => work.push(w), fakeFetch);
    await Promise.all(work);
    return response;
  };
  return { env, sent, send, fakeFetch };
}

const interaction = (type: number, player: string) => ({
  type,
  application_id: 'app',
  token: 'token',
  member: { user: { id: 'u' } },
  data: { name: 'faceit', options: [{ name: 'player', type: 3, value: player, focused: type === 4 }] },
});

test("answers only what Discord signed, including Discord's connection test", async () => {
  const { send } = setUp();
  assert.deepEqual(await (await send(signed({ type: 1 }))).json(), { type: 1 });
  assert.equal((await send(signed({ type: 1 }, '{"type":2}'))).status, 401);
  assert.equal((await send(new Request('https://bot.example', { method: 'POST', body: '{"type":1}' }))).status, 401);
  assert.equal((await send(new Request('https://bot.example'))).status, 405);
});

test('a command is answered later with a card, and the name is suggested from then on', async () => {
  const { send, sent } = setUp();
  assert.deepEqual(await (await send(signed(interaction(2, ' Nihil- ')))).json(), { type: 5 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.method, 'PATCH');
  assert.equal(sent[0]?.url, 'https://discord.com/api/v10/webhooks/app/token/messages/@original');
  assert.equal(sent[0]?.body.flags, 1 << 15);
  assert.match(sent[0]?.body.components[0].components[0].content, /Nihil-/);

  const suggested = await (await send(signed(interaction(4, 'nih')))).json();
  assert.deepEqual(suggested, { type: 8, data: { choices: [{ name: 'Nihil-', value: 'Nihil-' }] } });
});

test('errors are shown only to the user', async () => {
  const { send, sent } = setUp();
  await send(signed(interaction(2, 'nobody')));
  assert.deepEqual(sent.map((s) => s.method), ['DELETE', 'POST']);
  assert.equal(sent[1]?.body.flags, 64);
  assert.match(sent[1]?.body.content, /No FACEIT player named \*\*nobody\*\*/);
});

test('the schedule saves Elo', async () => {
  const { env, send, fakeFetch } = setUp();
  await send(signed(interaction(2, 'Nihil-')));
  await handleSchedule(env, fakeFetch);
  const checked = await env.DB.prepare('SELECT checked_at AS time FROM players').first<{ time: number }>();
  assert.ok(checked && checked.time > 0);
});
