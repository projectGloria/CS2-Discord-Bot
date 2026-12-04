import type { Player } from './faceit.ts';

/** A stretch of time during which every check returned the same Elo. Epoch milliseconds. */
export interface EloSpan {
  elo: number;
  firstSeen: number;
  lastSeen: number;
}

export interface KnownPlayer {
  id: string;
  nickname: string;
}

/** The parts of Cloudflare's D1 database that the bot uses. */
export interface Database {
  prepare(sql: string): Statement;
  /** Runs all statements or none, in one trip. */
  batch(statements: Statement[]): Promise<unknown>;
}
export interface Statement {
  bind(...values: (string | number)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

const LATEST_SPAN = 'SELECT id FROM elo_spans WHERE player_id = ?1 ORDER BY first_seen DESC, id DESC LIMIT 1';

/** The tables are in `migrations`. */
export class Store {
  readonly #db: Database;
  readonly #maxGap: number;

  /**
   * @param maxGap Longest time between two checks (ms) that still counts as continuous.
   *   After a longer gap a new span starts, since Elo may have moved and come back.
   */
  constructor(db: Database, maxGap: number) {
    this.#db = db;
    this.#maxGap = maxGap;
  }

  /** Saves the Elo that players had at a time, and starts tracking new players. */
  async recordElo(seen: { player: Pick<Player, 'id' | 'nickname' | 'elo'>; at: number }[]): Promise<void> {
    if (seen.length === 0) return;
    await this.#db.batch(
      seen.flatMap(({ player: { id, nickname, elo }, at }) => [
        this.#db
          .prepare(
            `INSERT INTO players (id, nickname, tracked_since) VALUES (?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET nickname = excluded.nickname`,
          )
          .bind(id, nickname, at),
        this.#db
          .prepare(
            `UPDATE elo_spans SET last_seen = MAX(last_seen, ?3)
             WHERE id = (${LATEST_SPAN}) AND elo = ?2 AND last_seen >= ?3 - ?4`,
          )
          .bind(id, elo, at, this.#maxGap),
        // Only if the statement above did not extend the latest span.
        this.#db
          .prepare(
            `INSERT INTO elo_spans (player_id, elo, first_seen, last_seen) SELECT ?1, ?2, ?3, ?3
             WHERE NOT EXISTS (SELECT 1 FROM elo_spans WHERE id = (${LATEST_SPAN}) AND elo = ?2 AND last_seen >= ?3)`,
          )
          .bind(id, elo, at),
      ]),
    );
  }

  /** The last span starting at or before `time`, and the first one starting after it. */
  async spansAround(playerId: string, time: number): Promise<{ before?: EloSpan; after?: EloSpan }> {
    const columns = 'elo, first_seen AS firstSeen, last_seen AS lastSeen';
    const [before, after] = await Promise.all([
      this.#db
        .prepare(
          `SELECT ${columns} FROM elo_spans WHERE player_id = ? AND first_seen <= ?
           ORDER BY first_seen DESC, id DESC LIMIT 1`,
        )
        .bind(playerId, time)
        .first<EloSpan>(),
      this.#db
        .prepare(
          `SELECT ${columns} FROM elo_spans WHERE player_id = ? AND first_seen > ?
           ORDER BY first_seen, id LIMIT 1`,
        )
        .bind(playerId, time)
        .first<EloSpan>(),
    ]);
    return { before: before ?? undefined, after: after ?? undefined };
  }

  /** Picks the players whose last check is longest ago, and counts them as checked now. */
  async nextToCheck(limit: number, now: number): Promise<KnownPlayer[]> {
    const { results } = await this.#db
      .prepare(
        `UPDATE players SET checked_at = ?
         WHERE id IN (SELECT id FROM players ORDER BY checked_at, tracked_since LIMIT ?)
         RETURNING id, nickname`,
      )
      .bind(now, limit)
      .all<KnownPlayer>();
    return results;
  }

  async playerByNickname(nickname: string, options: { ignoreCase: boolean }): Promise<KnownPlayer | undefined> {
    const collation = options.ignoreCase ? 'COLLATE NOCASE' : '';
    const player = await this.#db
      .prepare(`SELECT id, nickname FROM players WHERE nickname = ? ${collation} LIMIT 1`)
      .bind(nickname)
      .first<KnownPlayer>();
    return player ?? undefined;
  }

  async recordLookup(userId: string, playerId: string, now: number): Promise<void> {
    await this.#db
      .prepare(
        `INSERT INTO lookups (user_id, player_id, used_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id, player_id) DO UPDATE SET used_at = excluded.used_at`,
      )
      .bind(userId, playerId, now)
      .all();
  }

  /** Known nicknames containing `text`, with this user's most recent lookups first. */
  async suggest(userId: string, text: string, limit = 25): Promise<string[]> {
    const { results } = await this.#db
      .prepare(
        `SELECT p.nickname FROM players p
         LEFT JOIN lookups l ON l.player_id = p.id AND l.user_id = ?
         WHERE instr(lower(p.nickname), lower(?)) > 0
         ORDER BY l.used_at DESC NULLS LAST, p.nickname COLLATE NOCASE
         LIMIT ?`,
      )
      .bind(userId, text, limit)
      .all<{ nickname: string }>();
    return results.map((row) => row.nickname);
  }
}
