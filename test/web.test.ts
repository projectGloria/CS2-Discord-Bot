import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Faceit } from '../src/faceit.ts';
import { BrowserStore } from '../web/browser-store.ts';
import { levelProgress } from '../web/levels.ts';

const MINUTE = 60_000;
const player = (id: string, elo: number) => ({ id, nickname: id.toUpperCase(), elo });

function memory() {
  let saved: string | null = null;
  return { getItem: () => saved, setItem: (_key: string, value: string) => void (saved = value) };
}

test('the browser store keeps Elo between visits, and starts a new span after a gap', () => {
  const storage = memory();
  const first = new BrowserStore(storage);
  for (const minutes of [0, 10, 60]) first.recordElo(player('a', 1000), minutes * MINUTE);
  const second = new BrowserStore(storage);
  assert.deepEqual(second.spansAround('a', 30 * MINUTE), {
    before: { elo: 1000, firstSeen: 0, lastSeen: 10 * MINUTE },
    after: { elo: 1000, firstSeen: 60 * MINUTE, lastSeen: 60 * MINUTE },
  });
});

test('the browser store lists the latest lookups first and finds names', () => {
  const store = new BrowserStore(memory());
  for (const [id, time] of [['a', 1], ['b', 2], ['a', 3]] as const) {
    store.recordElo(player(id, 1000), time);
    store.recordLookup('', id, time);
  }
  assert.deepEqual(store.recent(), ['A', 'B']);
  assert.equal(store.playerByNickname('b', { ignoreCase: false }), undefined);
  assert.equal(store.playerByNickname('b', { ignoreCase: true })?.id, 'b');
});

test('a removed recent player keeps their Elo and comes back with the next lookup', () => {
  const storage = memory();
  const store = new BrowserStore(storage);
  for (const id of ['a', 'b']) store.recordElo(player(id, 1000), 1);
  store.removeRecent('A');
  const later = new BrowserStore(storage);
  assert.deepEqual(later.recent(), ['B']);
  assert.equal(later.spansAround('a', 1).before?.elo, 1000);
  later.recordLookup('', 'a', 2);
  assert.deepEqual(later.recent(), ['A', 'B']);
});

test('the browser store works with broken, full or blocked storage', () => {
  const broken = {
    getItem: () => '{oops',
    setItem: () => {
      throw new Error('full');
    },
  };
  for (const storage of [broken, undefined]) {
    const store = new BrowserStore(storage);
    store.recordElo(player('a', 1000), 1);
    assert.deepEqual(store.recent(), ['A']);
  }
});

test('level progress counts up to the first Elo of the next level', () => {
  assert.equal(levelProgress(1043)?.next, 5);
  assert.equal(levelProgress(1043)?.missing, 8);
  assert.equal(levelProgress(1051)?.next, 6);
  assert.equal(levelProgress(2000)?.missing, 1);
  assert.equal(levelProgress(2001), undefined);
});

test('searching asks for CS2 players at the given address', async () => {
  const answer = async (input: string | URL | Request) => {
    assert.equal(String(input), '/api/search/players?nickname=nihil&game=cs2&limit=20');
    return Response.json({ items: [{ nickname: 'Nihil-' }] });
  };
  assert.deepEqual(await new Faceit('key', answer, '/api').searchNicknames('nihil'), ['Nihil-']);
});

test('a player has a Steam ID only when FACEIT gives a usable one', async () => {
  const steamId = async (steam_id_64?: string) => {
    const raw = { player_id: 'a', nickname: 'A', steam_id_64, games: { cs2: { faceit_elo: 1000 } } };
    return (await new Faceit('key', async () => Response.json(raw)).playerByNickname('A')).steamId;
  };
  assert.equal(await steamId('76561190000000001'), '76561190000000001');
  assert.equal(await steamId(''), undefined);
  assert.equal(await steamId('../evil'), undefined);
  assert.equal(await steamId(), undefined);
});
