const BASE_URL = 'https://open.faceit.com/data/v4';
const PAGE_SIZE = 100;
const MAX_OFFSET = 1000;

export interface Player {
  id: string;
  nickname: string;
  elo: number;
  level?: number;
  /** Two letters, such as "ee". */
  country?: string;
  /** Where the player's matches are, such as "EU". */
  region?: string;
  avatar?: string;
}

export interface Match {
  id: string;
  /** Epoch milliseconds. */
  finishedAt: number;
  won: boolean;
}

/** The player's stats on one map. A best-of-three match has several. */
export interface Game {
  map: string;
  won: boolean;
  roundsWon: number;
  rounds: number;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  /** Average damage per round. */
  adr: number;
}

export type FaceitErrorKind = 'not-found' | 'no-cs2' | 'rate-limited' | 'unauthorized' | 'unavailable';

export class FaceitError extends Error {
  readonly kind: FaceitErrorKind;

  constructor(kind: FaceitErrorKind, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FaceitError';
    this.kind = kind;
  }
}

interface RawPlayer {
  player_id: string;
  nickname: string;
  avatar?: string;
  country?: string;
  games?: Record<string, { faceit_elo?: number; skill_level?: number; region?: string } | undefined>;
}

export interface RawMatch {
  match_id: string;
  status?: string;
  /** Epoch seconds. */
  finished_at?: number;
  results?: { winner?: string };
  teams?: Record<string, { players?: { player_id: string }[] } | undefined>;
}

function parsePlayer(raw: RawPlayer): Player {
  const elo = raw.games?.cs2?.faceit_elo;
  if (typeof elo !== 'number') {
    throw new FaceitError('no-cs2', `${raw.nickname} has no CS2 Elo`);
  }
  return {
    id: raw.player_id,
    nickname: raw.nickname,
    elo,
    level: raw.games?.cs2?.skill_level,
    country: raw.country,
    region: raw.games?.cs2?.region,
    // Empty for players without a picture.
    avatar: raw.avatar?.startsWith('https://') ? raw.avatar : undefined,
  };
}

/** Returns undefined for matches without a usable result, such as cancelled ones. */
export function parseMatch(raw: RawMatch, playerId: string): Match | undefined {
  const winner = raw.results?.winner;
  if (raw.status?.toLowerCase() !== 'finished' || !raw.finished_at || !winner) return undefined;
  const teams = Object.entries(raw.teams ?? {});
  const own = teams.find(([, team]) => team?.players?.some((p) => p.player_id === playerId));
  if (!own || !teams.some(([name]) => name === winner)) return undefined;
  return { id: raw.match_id, finishedAt: raw.finished_at * 1000, won: own[0] === winner };
}

/** FACEIT sends every number as text. Missing ones count as 0. */
function parseGame(stats: Record<string, unknown>): Game {
  const number = (name: string) => Number(stats[name]) || 0;
  return {
    map: String(stats['Map'] ?? 'unknown'),
    won: number('Result') === 1,
    roundsWon: number('Final Score'),
    rounds: number('Rounds'),
    kills: number('Kills'),
    deaths: number('Deaths'),
    assists: number('Assists'),
    headshots: number('Headshots'),
    adr: number('ADR'),
  };
}

/** Client for the official FACEIT Data API. */
export class Faceit {
  readonly #apiKey: string;
  readonly #fetch: typeof fetch;

  constructor(apiKey: string, fetchFn: typeof fetch = fetch) {
    this.#apiKey = apiKey;
    this.#fetch = fetchFn;
  }

  async playerByNickname(nickname: string): Promise<Player> {
    return parsePlayer(await this.#get<RawPlayer>('/players', { nickname }));
  }

  async playerById(id: string): Promise<Player> {
    return parsePlayer(await this.#get<RawPlayer>(`/players/${encodeURIComponent(id)}`));
  }

  /** CS2 matches with a result. `from` and `to` are epoch milliseconds. */
  async matches(playerId: string, from: number, to: number): Promise<Match[]> {
    return this.#history(playerId, from, to, Infinity);
  }

  /** The player's latest CS2 matches with a result, newest first: `count` or more, if there are that many. */
  async latestMatches(playerId: string, count: number, now: number): Promise<Match[]> {
    const matches = await this.#history(playerId, 0, now, count);
    return matches.sort((a, b) => b.finishedAt - a.finishedAt);
  }

  /** FACEIT returns the newest matches first, so this can stop once it has `enough`. */
  async #history(playerId: string, from: number, to: number, enough: number): Promise<Match[]> {
    const found = new Map<string, Match>();
    for (let offset = 0; offset <= MAX_OFFSET && found.size < enough; offset += PAGE_SIZE) {
      const page = await this.#get<{ items?: RawMatch[] }>(
        `/players/${encodeURIComponent(playerId)}/history`,
        {
          game: 'cs2',
          from: String(Math.floor(from / 1000)),
          to: String(Math.ceil(to / 1000)),
          offset: String(offset),
          limit: String(PAGE_SIZE),
        },
      );
      const items = page.items ?? [];
      for (const raw of items) {
        const match = parseMatch(raw, playerId);
        if (match) found.set(match.id, match);
      }
      if (items.length < PAGE_SIZE) break;
    }
    return [...found.values()];
  }

  /** Stats of CS2 games by match ID. `from` and `to` are epoch milliseconds, here for FACEIT too. */
  async games(playerId: string, from: number, to: number): Promise<Map<string, Game[]>> {
    const found = new Map<string, Game[]>();
    for (let offset = 0; offset <= MAX_OFFSET; offset += PAGE_SIZE) {
      const page = await this.#get<{ items?: { stats: Record<string, unknown> }[] }>(
        `/players/${encodeURIComponent(playerId)}/games/cs2/stats`,
        { from: String(from), to: String(to), offset: String(offset), limit: String(PAGE_SIZE) },
      );
      const items = page.items ?? [];
      for (const { stats } of items) {
        const matchId = String(stats['Match Id']);
        found.set(matchId, [...(found.get(matchId) ?? []), parseGame(stats)]);
      }
      if (items.length < PAGE_SIZE) break;
    }
    return found;
  }

  /** Unprocessed per-match stats, used only by the check script. */
  async rawStats(playerId: string, limit: number): Promise<Record<string, unknown>[]> {
    const page = await this.#get<{ items?: { stats: Record<string, unknown> }[] }>(
      `/players/${encodeURIComponent(playerId)}/games/cs2/stats`,
      { limit: String(limit) },
    );
    return (page.items ?? []).map((item) => item.stats);
  }

  async #get<T>(path: string, query: Record<string, string> = {}): Promise<T> {
    const search = new URLSearchParams(query).toString();
    const url = `${BASE_URL}${path}${search && `?${search}`}`;
    let response: Response;
    try {
      response = await this.#fetch(url, {
        headers: { Authorization: `Bearer ${this.#apiKey}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      });
      if (response.ok) return (await response.json()) as T;
    } catch (cause) {
      throw new FaceitError('unavailable', `FACEIT request failed: ${path}`, { cause });
    }
    // An unrecognised key gets a 400 with this error code, not a 401.
    const badToken = (await response.text().catch(() => '')).includes('invalid_token');
    const kind: FaceitErrorKind =
      response.status === 404 ? 'not-found'
      : response.status === 429 ? 'rate-limited'
      : badToken || response.status === 401 || response.status === 403 ? 'unauthorized'
      : 'unavailable';
    throw new FaceitError(kind, `FACEIT returned HTTP ${response.status} for ${path}`);
  }
}
