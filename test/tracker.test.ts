import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FaceitError, type Faceit, type FaceitErrorKind } from '../src/faceit.ts';
import { Store } from '../src/store.ts';
import { checkAll } from '../src/tracker.ts';

async function run(kind: FaceitErrorKind) {
  const store = new Store(':memory:', 1000);
  store.recordElo({ id: 'a', nickname: 'a', elo: 1 }, 1);
  store.recordElo({ id: 'b', nickname: 'b', elo: 1 }, 2);
  const playerById = async (id: string) => {
    if (id === 'a') throw new FaceitError(kind, 'failed');
    return { id, nickname: id, elo: 2 };
  };
  const ok = await checkAll({ playerById } as unknown as Faceit, store);
  const savedB = store.spansAround('b', 2).after?.elo;
  store.close();
  return { ok, savedB };
}

test('one failing player does not stop the others', async () => {
  assert.deepEqual(await run('unavailable'), { ok: true, savedB: 2 });
});

test('rate limiting ends the round', async () => {
  assert.deepEqual(await run('rate-limited'), { ok: false, savedB: undefined });
});
