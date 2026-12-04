import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Store } from '../src/store.ts';

const player = (nickname: string, elo = 1000) => ({ id: `id-${nickname}`, nickname, elo });

test('unchanged Elo extends a span; a change or a long gap starts a new one', () => {
  const store = new Store(':memory:', 15);
  store.recordElo(player('a'), 100);
  store.recordElo(player('a'), 110);
  store.recordElo(player('a', 1025), 120);
  store.recordElo(player('a', 1025), 200);
  assert.deepEqual({ ...store.spansAround('id-a', 115).before }, { elo: 1000, firstSeen: 100, lastSeen: 110 });
  assert.deepEqual({ ...store.spansAround('id-a', 115).after }, { elo: 1025, firstSeen: 120, lastSeen: 120 });
  assert.deepEqual({ ...store.spansAround('id-a', 150).after }, { elo: 1025, firstSeen: 200, lastSeen: 200 });
  assert.equal(store.spansAround('id-a', 50).before, undefined);
  store.close();
});

test('renames keep the same player and tracking start', () => {
  const store = new Store(':memory:', 15);
  store.recordElo(player('a'), 100);
  store.recordElo({ ...player('a'), nickname: 'renamed' }, 110);
  assert.deepEqual(store.players().map((p) => ({ ...p })), [{ id: 'id-a', nickname: 'renamed', trackedSince: 100 }]);
  store.close();
});

test("suggestions put the user's own recent lookups first and match any part", () => {
  const store = new Store(':memory:', 15);
  for (const name of ['Alpha', 'Beta', 'Nihil-', 'under_score']) store.recordElo(player(name), 1);
  store.recordLookup('u1', 'id-Beta', 1);
  store.recordLookup('u1', 'id-Nihil-', 2);
  store.recordLookup('u2', 'id-Alpha', 3);
  assert.deepEqual(store.suggest('u1', ''), ['Nihil-', 'Beta', 'Alpha', 'under_score']);
  assert.deepEqual(store.suggest('u1', 'HIL'), ['Nihil-']);
  assert.deepEqual(store.suggest('u1', '_'), ['under_score']);
  store.close();
});
