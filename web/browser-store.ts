import type { Player } from '../src/faceit.ts';
import type { EloSpan, SummaryStore } from '../src/summary.ts';

const KEY = 'elo-check';
const MAX_PLAYERS = 30;
const MAX_SPANS = 300;
/** Longest time between two lookups that still counts as continuous, as in the bot's store. */
const MAX_GAP = 15 * 60 * 1000;

interface SavedPlayer {
  id: string;
  nickname: string;
  /** 0 when removed from the recent players. */
  usedAt: number;
  /** Oldest first. */
  spans: EloSpan[];
}

/** Remembers looked up players and their Elo in this browser. */
export class BrowserStore implements SummaryStore {
  /** Most recently looked up first. */
  #players: SavedPlayer[] = [];
  readonly #storage: Pick<Storage, 'getItem' | 'setItem'> | undefined;

  constructor(storage: Pick<Storage, 'getItem' | 'setItem'> | undefined) {
    this.#storage = storage;
    try {
      const saved: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
      if (Array.isArray(saved)) this.#players = saved;
    } catch {
      // Unreadable, so start over.
    }
  }

  recordElo(player: Player, now: number): void {
    let saved = this.#players.find((p) => p.id === player.id);
    if (!saved) {
      saved = { id: player.id, nickname: player.nickname, usedAt: now, spans: [] };
      this.#players.push(saved);
    }
    saved.nickname = player.nickname;
    const last = saved.spans.at(-1);
    if (last && last.elo === player.elo && now - last.lastSeen <= MAX_GAP) {
      last.lastSeen = Math.max(last.lastSeen, now);
    } else {
      saved.spans.push({ elo: player.elo, firstSeen: now, lastSeen: now });
      saved.spans = saved.spans.slice(-MAX_SPANS);
    }
    this.#save();
  }

  recordLookup(_userId: string, playerId: string, now: number): void {
    const saved = this.#players.find((p) => p.id === playerId);
    if (!saved) return;
    saved.usedAt = now;
    this.#save();
  }

  playerByNickname(nickname: string, options: { ignoreCase: boolean }): { id: string } | undefined {
    const same = (name: string) =>
      options.ignoreCase ? name.toLowerCase() === nickname.toLowerCase() : name === nickname;
    return this.#players.find((p) => same(p.nickname));
  }

  spansAround(playerId: string, time: number): { before?: EloSpan; after?: EloSpan } {
    const spans = this.#players.find((p) => p.id === playerId)?.spans ?? [];
    return {
      before: spans.findLast((s) => s.firstSeen <= time),
      after: spans.find((s) => s.firstSeen > time),
    };
  }

  /** Nicknames looked up in this browser, most recent first. */
  recent(): string[] {
    return this.#players.filter((p) => p.usedAt > 0).map((p) => p.nickname);
  }

  /** Until the next lookup. The player's Elo is kept, because older Elo cannot be asked for again. */
  removeRecent(nickname: string): void {
    for (const player of this.#players) if (player.nickname === nickname) player.usedAt = 0;
    this.#save();
  }

  #save(): void {
    this.#players = this.#players.sort((a, b) => b.usedAt - a.usedAt).slice(0, MAX_PLAYERS);
    try {
      this.#storage?.setItem(KEY, JSON.stringify(this.#players));
    } catch {
      // Storage is full or blocked. The page still works, but forgets when it is closed.
    }
  }
}
