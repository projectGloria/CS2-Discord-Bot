import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FaceitError, type Faceit, type FaceitErrorKind } from '../src/faceit.ts';
import { Store } from '../src/store.ts';
import { checkElo } from '../src/tracker.ts';
import { emptyDatabase } from './database.ts';

/** The Elo saved for the second player, when the first one fails. */
async function savedAfter(kind: FaceitErrorKind) {
  const store = new Store(emptyDatabase(), 1000);
  await store.recordElo(['a', 'b'].map((id, i) => ({ player: { id, nickname: id, elo: 1 }, at: i })));
  const playerById = async (id: string) => {
    if (id === 'a') throw new FaceitError(kind, 'failed');
    return { id, nickname: id, elo: 2 };
  };
  await checkElo({ playerById } as unknown as Faceit, store, 10, () => 5);
  return (await store.spansAround('b', 2)).after?.elo;
}

test('one failing player does not stop the others', async () => {
  assert.equal(await savedAfter('unavailable'), 2);
});

test('rate limiting ends the round', async () => {
  assert.equal(await savedAfter('rate-limited'), undefined);
});
