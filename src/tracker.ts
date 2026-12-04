import { FaceitError, type Faceit, type Player } from './faceit.ts';
import type { Store } from './store.ts';

/** Saves the current Elo of up to `limit` known players, starting with those whose last check is longest ago. */
export async function checkElo(faceit: Faceit, store: Store, limit: number, now = Date.now): Promise<void> {
  const seen: { player: Player; at: number }[] = [];
  for (const { id, nickname } of await store.nextToCheck(limit, now())) {
    try {
      const player = await faceit.playerById(id);
      seen.push({ player, at: now() });
    } catch (error) {
      console.warn(`Could not check ${nickname}: ${error instanceof Error ? error.message : error}`);
      // Asking for more would only make it worse. The next round is soon.
      if (error instanceof FaceitError && error.kind === 'rate-limited') break;
    }
  }
  await store.recordElo(seen);
}
