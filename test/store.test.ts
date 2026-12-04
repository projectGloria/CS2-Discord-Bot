import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Store } from '../src/store.ts';
import { emptyDatabase } from './database.ts';

const seen = (nickname: string, at: number, elo = 1000) => ({ player: { id: `id-${nickname}`, nickname, elo }, at });

test('unchanged Elo extends a span; a change or a long gap starts a new one', async () => {
  const store = new Store(emptyDatabase(), 15);
  await store.recordElo([seen('a', 100)]);
  await store.recordElo([seen('a', 110), seen('b', 110, 1025)]);
  await store.recordElo([seen('a', 120, 1025)]);
  await store.recordElo([seen('a', 200, 1025)]);
  assert.deepEqual(await store.spansAround('id-a', 115), {
    before: { elo: 1000, firstSeen: 100, lastSeen: 110 },
    after: { elo: 1025, firstSeen: 120, lastSeen: 120 },
  });
  assert.deepEqual((await store.spansAround('id-a', 150)).after, { elo: 1025, firstSeen: 200, lastSeen: 200 });
  assert.equal((await store.spansAround('id-a', 50)).before, undefined);
  assert.deepEqual((await store.spansAround('id-b', 150)).before, { elo: 1025, firstSeen: 110, lastSeen: 110 });
});

test('Elo that changes and comes back gets its own span', async () => {
  const store = new Store(emptyDatabase(), 15);
  for (const [at, elo] of [[100, 1000], [110, 1030], [120, 1000]] as const) await store.recordElo([seen('a', at, elo)]);
  assert.deepEqual((await store.spansAround('id-a', 115)).after, { elo: 1000, firstSeen: 120, lastSeen: 120 });
  assert.deepEqual((await store.spansAround('id-a', 105)).before, { elo: 1000, firstSeen: 100, lastSeen: 100 });
});

test('renames keep the same player', async () => {
  const store = new Store(emptyDatabase(), 15);
  await store.recordElo([seen('a', 100)]);
  await store.recordElo([{ player: { ...seen('a', 110).player, nickname: 'renamed' }, at: 110 }]);
  assert.deepEqual(await store.nextToCheck(10, 120), [{ id: 'id-a', nickname: 'renamed' }]);
});

test('players take turns being checked', async () => {
  const store = new Store(emptyDatabase(), 15);
  await store.recordElo(['a', 'b', 'c'].map((name, i) => seen(name, i)));
  const next = async (now: number) => (await store.nextToCheck(2, now)).map((p) => p.nickname).sort();
  assert.deepEqual(await next(10), ['a', 'b']);
  assert.deepEqual(await next(20), ['a', 'c']);
  assert.deepEqual(await next(30), ['a', 'b']);
});

test("suggestions put the user's own recent lookups first and match any part", async () => {
  const store = new Store(emptyDatabase(), 15);
  await store.recordElo(['Alpha', 'Beta', 'Nihil-', 'under_score'].map((name) => seen(name, 1)));
  await store.recordLookup('u1', 'id-Beta', 1);
  await store.recordLookup('u1', 'id-Nihil-', 2);
  await store.recordLookup('u2', 'id-Alpha', 3);
  assert.deepEqual(await store.suggest('u1', ''), ['Nihil-', 'Beta', 'Alpha', 'under_score']);
  assert.deepEqual(await store.suggest('u1', 'HIL'), ['Nihil-']);
  assert.deepEqual(await store.suggest('u1', '_'), ['under_score']);
});
