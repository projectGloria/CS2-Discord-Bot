import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Faceit, FaceitError, parseMatch, type RawMatch } from '../src/faceit.ts';

const raw = (winner: string, overrides: Partial<RawMatch> = {}): RawMatch => ({
  match_id: 'm1',
  status: 'finished',
  finished_at: 1_700_000_000,
  results: { winner },
  teams: {
    faction1: { players: [{ player_id: 'me' }] },
    faction2: { players: [{ player_id: 'them' }] },
  },
  ...overrides,
});

test('win or loss is read from the faction the player was on', () => {
  assert.equal(parseMatch(raw('faction1'), 'me')?.won, true);
  assert.equal(parseMatch(raw('faction2'), 'me')?.won, false);
  assert.equal(parseMatch(raw('faction2'), 'them')?.won, true);
  assert.equal(parseMatch(raw('faction1'), 'me')?.finishedAt, 1_700_000_000_000);
});

test('matches without a usable result are ignored', () => {
  assert.equal(parseMatch(raw('faction1', { status: 'cancelled' }), 'me'), undefined);
  assert.equal(parseMatch(raw('faction1', { results: undefined }), 'me'), undefined);
  assert.equal(parseMatch(raw(''), 'me'), undefined);
  assert.equal(parseMatch(raw('faction1'), 'stranger'), undefined);
});

test('history is requested in seconds and follows pages', async () => {
  const urls: URL[] = [];
  const faceit = new Faceit('key', async (input, init) => {
    const url = new URL(String(input));
    urls.push(url);
    assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer key');
    const offset = Number(url.searchParams.get('offset'));
    const items = Array.from({ length: offset === 0 ? 100 : 5 }, (_, i) =>
      raw('faction1', { match_id: `m${offset + i}` }),
    );
    return Response.json({ items });
  });
  assert.equal((await faceit.matches('me', 5_000_000, 9_000_000)).length, 105);
  assert.equal(urls.length, 2);
  assert.equal(urls[0]?.searchParams.get('from'), '5000');
  assert.equal(urls[0]?.searchParams.get('to'), '9000');
});

test('failures become typed errors', async () => {
  const kindFor = async (reply: () => Promise<Response>) => {
    try {
      await new Faceit('key', reply).playerByNickname('x');
    } catch (error) {
      return error instanceof FaceitError ? error.kind : error;
    }
  };
  const status = (code: number) => async () => new Response('{}', { status: code });
  assert.equal(await kindFor(status(404)), 'not-found');
  assert.equal(await kindFor(status(429)), 'rate-limited');
  assert.equal(await kindFor(status(403)), 'unauthorized');
  assert.equal(await kindFor(async () => Response.json({ error: 'invalid_token' }, { status: 400 })), 'unauthorized');
  assert.equal(await kindFor(status(503)), 'unavailable');
  assert.equal(await kindFor(() => Promise.reject(new TypeError('offline'))), 'unavailable');
  assert.equal(await kindFor(async () => Response.json({ player_id: '1', nickname: 'x' })), 'no-cs2');
});

test('match stats are read from text and grouped by match', async () => {
  const stats = {
    'Match Id': 'm1', Map: 'de_cache', Result: '0', 'Final Score': '5', Rounds: '18',
    Kills: '13', Deaths: '18', Assists: '3', Headshots: '5', ADR: '75.1',
  };
  const faceit = new Faceit('key', async (input) => {
    assert.equal(new URL(String(input)).searchParams.get('from'), '5000000', 'milliseconds');
    return Response.json({ items: [{ stats }, { stats: { ...stats, Map: 'de_nuke', Result: '1' } }] });
  });
  const games = (await faceit.games('me', 5_000_000, 9_000_000)).get('m1');
  assert.deepEqual(games?.[0], {
    map: 'de_cache', won: false, roundsWon: 5, rounds: 18, kills: 13, deaths: 18, assists: 3, headshots: 5, adr: 75.1,
  });
  assert.equal(games?.[1]?.won, true);
});
