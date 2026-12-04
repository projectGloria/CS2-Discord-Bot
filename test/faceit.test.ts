import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Faceit, FaceitError, parseMatch, parseMatchDetails, type RawMatch } from '../src/faceit.ts';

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

test('a match lists the player\'s own teammates', () => {
  const players = [{ player_id: 'me' }, { player_id: 'a', nickname: 'A', avatar: 'https://a/a.jpg' }, { player_id: 'b', nickname: 'B', avatar: '' }];
  const match = parseMatch(
    {
      match_id: '1',
      status: 'finished',
      finished_at: 1,
      results: { winner: 'x' },
      teams: { x: { players }, y: { players: [{ player_id: 'c', nickname: 'C' }] } },
    },
    'me',
  );
  assert.deepEqual(match?.teammates, [
    { id: 'a', nickname: 'A', avatar: 'https://a/a.jpg' },
    { id: 'b', nickname: 'B', avatar: undefined },
  ]);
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

test('match details combine the room with the stats', () => {
  const details = parseMatchDetails(
    {
      started_at: 1,
      teams: { faction1: { faction_id: 't', stats: { rating: 1190 }, roster: [{ player_id: 'a', avatar: '', game_skill_level: 5 }] } },
    },
    {
      rounds: [
        {
          round_stats: { Map: 'de_cache' },
          teams: [
            {
              team_id: 't',
              team_stats: { Team: 'team_A', 'Final Score': '13', 'Team Win': '1' },
              players: [{ player_id: 'a', nickname: 'A', player_stats: { Kills: '8', 'Triple Kills': '1', 'Penta Kills': '1', '1v1Wins': '1', '1v1Count': '2' } }],
            },
          ],
        },
      ],
    },
  );
  assert.equal(details.startedAt, 1000);
  const team = details.maps[0]?.teams[0];
  assert.deepEqual([team?.averageElo, team?.won, team?.score, team?.overtime], [1190, true, 13, 0]);
  const player = team?.players[0];
  assert.deepEqual([player?.level, player?.avatar, player?.kills, player?.multiKills], [5, undefined, 8, 2]);
  assert.deepEqual([player?.clutchesWon, player?.clutches, player?.deaths], [1, 2, 0]);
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
