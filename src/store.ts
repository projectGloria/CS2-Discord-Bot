import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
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
  trackedSince: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    nickname TEXT NOT NULL,
    tracked_since INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS elo_spans (
    id INTEGER PRIMARY KEY,
    player_id TEXT NOT NULL REFERENCES players(id),
    elo INTEGER NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS elo_spans_by_player ON elo_spans (player_id, first_seen);
  CREATE TABLE IF NOT EXISTS lookups (
    user_id TEXT NOT NULL,
    player_id TEXT NOT NULL REFERENCES players(id),
    used_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, player_id)
  ) STRICT;
`;

const PLAYER_COLUMNS = 'id, nickname, tracked_since AS trackedSince';

export class Store {
  readonly #db: DatabaseSync;
  readonly #maxGap: number;

  /**
   * @param maxGap Longest time between two checks (ms) that still counts as continuous.
   *   After a longer gap a new span starts, since Elo may have moved and come back.
   */
  constructor(path: string, maxGap: number) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode = WAL');
    this.#db.exec(SCHEMA);
    this.#maxGap = maxGap;
  }

  /** Saves a player's current Elo, and starts tracking them if they are new. */
  recordElo(player: Player, now: number): void {
    this.#db
      .prepare(
        `INSERT INTO players (id, nickname, tracked_since) VALUES (?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET nickname = excluded.nickname`,
      )
      .run(player.id, player.nickname, now);
    const last = this.#db
      .prepare(
        `SELECT id, elo, last_seen AS lastSeen FROM elo_spans
         WHERE player_id = ? ORDER BY first_seen DESC, id DESC LIMIT 1`,
      )
      .get(player.id) as { id: number; elo: number; lastSeen: number } | undefined;
    if (last && last.elo === player.elo && now - last.lastSeen <= this.#maxGap) {
      this.#db.prepare('UPDATE elo_spans SET last_seen = MAX(last_seen, ?) WHERE id = ?').run(now, last.id);
    } else {
      this.#db
        .prepare('INSERT INTO elo_spans (player_id, elo, first_seen, last_seen) VALUES (?, ?, ?, ?)')
        .run(player.id, player.elo, now, now);
    }
  }

  /** The last span starting at or before `time`, and the first one starting after it. */
  spansAround(playerId: string, time: number): { before?: EloSpan; after?: EloSpan } {
    const columns = 'elo, first_seen AS firstSeen, last_seen AS lastSeen';
    const before = this.#db
      .prepare(
        `SELECT ${columns} FROM elo_spans WHERE player_id = ? AND first_seen <= ?
         ORDER BY first_seen DESC, id DESC LIMIT 1`,
      )
      .get(playerId, time) as EloSpan | undefined;
    const after = this.#db
      .prepare(
        `SELECT ${columns} FROM elo_spans WHERE player_id = ? AND first_seen > ?
         ORDER BY first_seen, id LIMIT 1`,
      )
      .get(playerId, time) as EloSpan | undefined;
    return { before, after };
  }

  players(): KnownPlayer[] {
    return this.#db
      .prepare(`SELECT ${PLAYER_COLUMNS} FROM players ORDER BY tracked_since`)
      .all() as unknown as KnownPlayer[];
  }

  player(id: string): KnownPlayer | undefined {
    return this.#db.prepare(`SELECT ${PLAYER_COLUMNS} FROM players WHERE id = ?`).get(id) as
      | KnownPlayer
      | undefined;
  }

  playerByNickname(nickname: string, options: { ignoreCase: boolean }): KnownPlayer | undefined {
    const collation = options.ignoreCase ? 'COLLATE NOCASE' : '';
    return this.#db
      .prepare(`SELECT ${PLAYER_COLUMNS} FROM players WHERE nickname = ? ${collation} LIMIT 1`)
      .get(nickname) as KnownPlayer | undefined;
  }

  recordLookup(userId: string, playerId: string, now: number): void {
    this.#db
      .prepare(
        `INSERT INTO lookups (user_id, player_id, used_at) VALUES (?, ?, ?)
         ON CONFLICT (user_id, player_id) DO UPDATE SET used_at = excluded.used_at`,
      )
      .run(userId, playerId, now);
  }

  /** Known nicknames containing `text`, with this user's most recent lookups first. */
  suggest(userId: string, text: string, limit = 25): string[] {
    const rows = this.#db
      .prepare(
        `SELECT p.nickname FROM players p
         LEFT JOIN lookups l ON l.player_id = p.id AND l.user_id = ?
         WHERE instr(lower(p.nickname), lower(?)) > 0
         ORDER BY l.used_at DESC NULLS LAST, p.nickname COLLATE NOCASE
         LIMIT ?`,
      )
      .all(userId, text, limit) as { nickname: string }[];
    return rows.map((row) => row.nickname);
  }

  close(): void {
    this.#db.close();
  }
}
