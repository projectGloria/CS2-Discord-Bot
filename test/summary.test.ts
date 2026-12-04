import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FaceitError, type Faceit, type Game, type Match } from '../src/faceit.ts';
import { Store } from '../src/store.ts';
import { eloAt, summarize, type Summary } from '../src/summary.ts';
import { emptyDatabase } from './database.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = 1_700_000_000_000;
const CUTOFF = NOW - 24 * HOUR;
const me = { id: 'me', nickname: 'Nihil-' };

const match = (finishedAt: number, won = false): Match => ({ id: String(finishedAt), finishedAt, won });

const game: Game = {
  map: 'de_nuke', won: false, roundsWon: 5, rounds: 18, kills: 13, deaths: 18, assists: 3, headshots: 5, adr: 75.1,
};

const brief = (s: Summary) => {
  const won = s.matches.filter((m) => m.won).length;
  return `${won}W ${s.matches.length - won}L, ${s.estimated ? 'about ' : ''}${s.eloChange}, now ${s.elo}`;
};

/** Stands in for FACEIT, returning only matches inside the requested range. */
function fakeFaceit(elo: number, matches: Match[]): Faceit {
  const fake: Pick<Faceit, 'playerById' | 'playerByNickname' | 'matches' | 'latestMatches' | 'games'> = {
    playerById: async () => ({ ...me, elo }),
    playerByNickname: async (nickname) => {
      if (nickname !== me.nickname) throw new FaceitError('not-found', 'no such player');
      return { ...me, elo };
    },
    matches: async (_id, from, to) => matches.filter((m) => m.finishedAt >= from && m.finishedAt <= to),
    latestMatches: async (_id, count) =>
      [...matches].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, count),
    games: async () => new Map([[String(NOW - HOUR), [game]]]),
  };
  return fake as Faceit;
}

test('eloAt uses a saved value only when no match could have changed it', () => {
  const before = { elo: 1000, firstSeen: 10, lastSeen: 20 };
  const after = { elo: 1030, firstSeen: 60, lastSeen: 70 };
  assert.equal(eloAt(15, { before }, [match(18)]), 1000, 'seen on both sides of the cutoff');
  assert.equal(eloAt(40, { before, after }, []), 1000, 'bot off, nothing played');
  assert.equal(eloAt(40, { before, after }, [match(50)]), 1000, 'played after the cutoff');
  assert.equal(eloAt(40, { before, after }, [match(30)]), 1030, 'played before the cutoff');
  assert.equal(eloAt(40, { before, after }, [match(30), match(50)]), undefined, 'played on both sides');
  assert.equal(eloAt(40, {}, []), undefined);
});

test('counts matches by finish time and reports the Elo change', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  await store.recordElo([{ player: { ...me, elo: 1040 }, at: CUTOFF - 5 * MINUTE }]);
  await store.recordElo([{ player: { ...me, elo: 1040 }, at: CUTOFF + 5 * MINUTE }]);
  const matches = [
    match(CUTOFF - HOUR, true),
    match(CUTOFF + 10 * MINUTE),
    match(CUTOFF + 2 * HOUR, true),
    match(CUTOFF + 3 * HOUR),
    match(CUTOFF + 4 * HOUR, true),
    match(CUTOFF + 5 * HOUR),
  ];
  const summary = await summarize(fakeFaceit(1010, matches), store, 'Nihil-', 'u', 'today', NOW);
  assert.equal(brief(summary), '2W 3L, -30, now 1010');
  assert.deepEqual(summary.matches.map((m) => m.won), [false, true, false, true, false], 'newest first');
  assert.deepEqual(await store.suggest('u', ''), ['Nihil-']);
});

test('a match during a long outage before the cutoff is noticed', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  await store.recordElo([{ player: { ...me, elo: 1000 }, at: CUTOFF - 48 * HOUR }]);
  const matches = [match(CUTOFF - 40 * HOUR, true), match(CUTOFF + HOUR, true)];
  const summary = await summarize(fakeFaceit(1060, matches), store, 'Nihil-', 'u', 'today', NOW);
  assert.equal(summary.estimated, true);
  assert.equal(summary.eloChange, 29);
});

test('a first lookup estimates the gain from results', async () => {
  const played = new Store(emptyDatabase(), 15 * MINUTE);
  const first = await summarize(fakeFaceit(1010, [match(NOW - HOUR)]), played, 'Nihil-', 'u', 'today', NOW);
  assert.equal(
    brief(first),
    '0W 1L, about -29, now 1010',
  );

  const idle = new Store(emptyDatabase(), 15 * MINUTE);
  const none = await summarize(fakeFaceit(1010, []), idle, 'Nihil-', 'u', 'today', NOW);
  assert.equal(brief(none), '0W 0L, 0, now 1010');
});

test('known players are found with the wrong capitals; unknown ones are not saved', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  const faceit = fakeFaceit(1010, []);
  await assert.rejects(summarize(faceit, store, 'nihil-', 'u', 'today', NOW), { kind: 'not-found' });
  assert.deepEqual(await store.suggest('u', ''), []);
  await summarize(faceit, store, 'Nihil-', 'u', 'today', NOW);
  assert.equal((await summarize(faceit, store, 'nihil-', 'u', 'today', NOW)).nickname, 'Nihil-');
});

test('week and month use their own start', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  await store.recordElo([{ player: { ...me, elo: 1000 }, at: NOW - 8 * 24 * HOUR }]);
  const matches = [match(NOW - 20 * 24 * HOUR), match(NOW - 3 * 24 * HOUR, true), match(NOW - HOUR, true)];
  const faceit = fakeFaceit(1050, matches);
  assert.equal(
    brief(await summarize(faceit, store, 'Nihil-', 'u', 'week', NOW)),
    '2W 0L, 50, now 1050',
  );
  assert.equal(
    brief(await summarize(faceit, store, 'Nihil-', 'u', 'month', NOW)),
    '2W 1L, about 21, now 1050',
  );
});

test('week starts at midnight, whatever the time now', async () => {
  const midnight = Date.UTC(2026, 10, 26, 21);
  const faceit = fakeFaceit(1000, [match(midnight - 1), match(midnight), match(midnight + HOUR)]);
  for (const now of [Date.UTC(2026, 11, 3, 21, 1), Date.UTC(2026, 11, 4, 20, 59)]) {
    const store = new Store(emptyDatabase(), 15 * MINUTE);
    const summary = await summarize(faceit, store, 'Nihil-', 'u', 'week', now);
    assert.equal(summary.matches.length, 2);
  }
});

test('last 30 matches counts exactly 30 and starts before the oldest one', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  const matches = Array.from({ length: 40 }, (_, i) => match(NOW - (i + 1) * 24 * HOUR, i % 3 === 0));
  await store.recordElo([{ player: { ...me, elo: 1200 }, at: NOW - 30.5 * 24 * HOUR }]);
  const summary = await summarize(fakeFaceit(1100, matches), store, 'Nihil-', 'u', 'matches30', NOW);
  assert.equal(
    brief(summary),
    '10W 20L, -100, now 1100',
  );
});

test('last 30 matches works for players with few or no matches', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  const few = await summarize(fakeFaceit(1000, [match(NOW - HOUR)]), store, 'Nihil-', 'u', 'matches30', NOW);
  assert.equal(brief(few), '0W 1L, about -29, now 1000');
  const none = await summarize(fakeFaceit(1000, []), store, 'Nihil-', 'u', 'matches30', NOW);
  assert.equal(brief(none), '0W 0L, 0, now 1000');
});

test('only matches from before tracking are estimated', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  await store.recordElo([{ player: { ...me, elo: 1043 }, at: NOW - 24 * HOUR }]);
  const matches = [match(NOW - 72 * HOUR), match(NOW - 48 * HOUR), match(NOW - HOUR, true)];
  const summary = await summarize(fakeFaceit(1077, matches), store, 'Nihil-', 'u', 'week', NOW);
  assert.equal(summary.eloChange, 34 - 2 * 29);
  assert.equal(summary.estimated, true);
});

test('stats are added to their match, and the summary survives without them', async () => {
  const store = new Store(emptyDatabase(), 15 * MINUTE);
  const faceit = fakeFaceit(1000, [match(NOW - HOUR), match(NOW - 2 * HOUR)]);
  const summary = await summarize(faceit, store, 'Nihil-', 'u', 'today', NOW);
  assert.deepEqual(summary.matches.map((m) => m.games), [[game], []]);

  faceit.games = () => Promise.reject(new FaceitError('unavailable', 'down'));
  const without = await summarize(faceit, store, 'Nihil-', 'u', 'today', NOW);
  assert.deepEqual(without.matches.map((m) => m.games), [[], []]);
});
