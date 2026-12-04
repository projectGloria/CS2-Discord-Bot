import { setTimeout as sleep } from 'node:timers/promises';
import { FaceitError, type Faceit } from './faceit.ts';
import type { Store } from './store.ts';

const MAX_DELAY = 60 * 60 * 1000;

/** Saves every known player's current Elo once. Returns false if FACEIT asked us to slow down. */
export async function checkAll(faceit: Faceit, store: Store, signal?: AbortSignal): Promise<boolean> {
  for (const { id, nickname } of store.players()) {
    if (signal?.aborted) break;
    try {
      const player = await faceit.playerById(id);
      if (signal?.aborted) break;
      store.recordElo(player, Date.now());
    } catch (error) {
      console.warn(`Could not check ${nickname}: ${error instanceof Error ? error.message : error}`);
      if (error instanceof FaceitError && error.kind === 'rate-limited') return false;
    }
  }
  return true;
}

/** Runs checkAll every `interval` ms until aborted, waiting longer while rate limited. */
export async function runTracker(
  faceit: Faceit,
  store: Store,
  interval: number,
  signal: AbortSignal,
): Promise<void> {
  let delay = interval;
  while (!signal.aborted) {
    const ok = await checkAll(faceit, store, signal);
    delay = ok ? interval : Math.max(interval, Math.min(delay * 2, MAX_DELAY));
    await sleep(delay, undefined, { signal }).catch(() => {});
  }
}
