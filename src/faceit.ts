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
  /** The 17-digit ID in the address of the player's Steam profile. */
  steamId?: string;
}

export interface Teammate {
  id: string;
  nickname: string;
  avatar?: string;
}

export interface Match {
  id: string;
  /** Epoch milliseconds. */
  finishedAt: number;
  won: boolean;
  teammates?: Teammate[];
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

/** Everyone's stats in one match. */
export interface MatchDetails {
  /** Such as "Europe 5v5 Queue". */
  competition?: string;
  /** Epoch milliseconds. */
  startedAt?: number;
  finishedAt?: number;
  maps: MatchMap[];
}

export interface MatchMap {
  map: string;
  teams: MatchTeam[];
}

export interface MatchTeam {
  name: string;
  averageElo?: number;
  won: boolean;
  score: number;
  firstHalf: number;
  secondHalf: number;
  overtime: number;
  players: Scorer[];
}

export interface Scorer extends Teammate {
  level?: number;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  adr: number;
  mvps: number;
  /** First duels of a round. */
  entries: number;
  entriesWon: number;
  /** Alone against one or two enemies. */
  clutches: number;
  clutchesWon: number;
  /** Rounds with three or more kills. */
  multiKills: number;
  enemiesFlashed: number;
  utilityDamage: number;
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
  steam_id_64?: string;
  games?: Record<string, { faceit_elo?: number; skill_level?: number; region?: string } | undefined>;
}

export interface RawMatch {
  match_id: string;
  status?: string;
  /** Epoch seconds. */
  finished_at?: number;
  results?: { winner?: string };
  teams?: Record<string, { players?: { player_id: string; nickname?: string; avatar?: string }[] } | undefined>;
}

export interface RawRoom {
  competition_name?: string;
  /** Epoch seconds. */
  started_at?: number;
  finished_at?: number;
  teams?: Record<
    string,
    | {
        faction_id?: string;
        stats?: { rating?: number };
        roster?: { player_id: string; avatar?: string; game_skill_level?: number }[];
      }
    | undefined
  >;
}

type RawStats = Record<string, unknown>;

export interface RawMatchStats {
  rounds?: {
    round_stats?: RawStats;
    teams?: {
      team_id?: string;
      team_stats?: RawStats;
      players?: { player_id: string; nickname: string; player_stats?: RawStats }[];
    }[];
  }[];
}

/** Empty for players without a picture. */
const parseAvatar = (url?: string) => (url?.startsWith('https://') ? url : undefined);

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
    avatar: parseAvatar(raw.avatar),
    steamId: /^[0-9]{17}$/.test(raw.steam_id_64 ?? '') ? raw.steam_id_64 : undefined,
  };
}

/** Returns undefined for matches without a usable result, such as cancelled ones. */
export function parseMatch(raw: RawMatch, playerId: string): Match | undefined {
  const winner = raw.results?.winner;
  if (raw.status?.toLowerCase() !== 'finished' || !raw.finished_at || !winner) return undefined;
  const teams = Object.entries(raw.teams ?? {});
  const own = teams.find(([, team]) => team?.players?.some((p) => p.player_id === playerId));
  if (!own || !teams.some(([name]) => name === winner)) return undefined;
  const teammates = (own[1]?.players ?? [])
    .filter((p) => p.player_id !== playerId)
    .map((p) => ({ id: p.player_id, nickname: p.nickname ?? '', avatar: parseAvatar(p.avatar) }));
  return { id: raw.match_id, finishedAt: raw.finished_at * 1000, won: own[0] === winner, teammates };
}

/** FACEIT sends every number as text. Missing ones count as 0. */
const numbersIn = (stats: RawStats = {}) => (name: string) => Number(stats[name]) || 0;

/** The room knows the pictures, levels and Elo. The stats know the rest. */
export function parseMatchDetails(room: RawRoom, stats: RawMatchStats): MatchDetails {
  const rooms = Object.values(room.teams ?? {});
  const roster = new Map(rooms.flatMap((team) => team?.roster ?? []).map((p) => [p.player_id, p]));
  const parseScorer = (id: string, nickname: string, playerStats?: RawStats): Scorer => {
    const number = numbersIn(playerStats);
    return {
      id,
      nickname,
      avatar: parseAvatar(roster.get(id)?.avatar),
      level: roster.get(id)?.game_skill_level,
      kills: number('Kills'),
      deaths: number('Deaths'),
      assists: number('Assists'),
      headshots: number('Headshots'),
      adr: number('ADR'),
      mvps: number('MVPs'),
      entries: number('Entry Count'),
      entriesWon: number('Entry Wins'),
      clutches: number('1v1Count') + number('1v2Count'),
      clutchesWon: number('1v1Wins') + number('1v2Wins'),
      multiKills: number('Triple Kills') + number('Quadro Kills') + number('Penta Kills'),
      enemiesFlashed: number('Enemies Flashed'),
      utilityDamage: number('Utility Damage'),
    };
  };
  return {
    competition: room.competition_name,
    startedAt: room.started_at ? room.started_at * 1000 : undefined,
    finishedAt: room.finished_at ? room.finished_at * 1000 : undefined,
    maps: (stats.rounds ?? []).map((round) => ({
      map: String(round.round_stats?.['Map'] ?? 'unknown'),
      teams: (round.teams ?? []).map((team) => {
        const number = numbersIn(team.team_stats);
        return {
          name: String(team.team_stats?.['Team'] ?? 'Team'),
          averageElo: rooms.find((r) => r?.faction_id === team.team_id)?.stats?.rating,
          won: number('Team Win') === 1,
          score: number('Final Score'),
          firstHalf: number('First Half Score'),
          secondHalf: number('Second Half Score'),
          overtime: number('Overtime score'),
          players: (team.players ?? []).map((p) => parseScorer(p.player_id, p.nickname, p.player_stats)),
        };
      }),
    })),
  };
}

function parseGame(stats: RawStats): Game {
  const number = numbersIn(stats);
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
  readonly #baseUrl: string;

  /** Leave `apiKey` empty when `baseUrl` adds it. */
  constructor(
    apiKey: string,
    // Browsers refuse to run fetch as a method of another object.
    fetchFn: typeof fetch = (...args) => fetch(...args),
    baseUrl = BASE_URL,
  ) {
    this.#apiKey = apiKey;
    this.#fetch = fetchFn;
    this.#baseUrl = baseUrl;
  }

  async playerByNickname(nickname: string): Promise<Player> {
    return parsePlayer(await this.#get<RawPlayer>('/players', { nickname }));
  }

  async playerById(id: string): Promise<Player> {
    return parsePlayer(await this.#get<RawPlayer>(`/players/${encodeURIComponent(id)}`));
  }

  /** Nicknames of CS2 players similar to `text`. Unlike `playerByNickname`, this ignores capital letters. */
  async searchNicknames(text: string): Promise<string[]> {
    const page = await this.#get<{ items?: { nickname: string }[] }>('/search/players', {
      nickname: text,
      game: 'cs2',
      limit: '20',
    });
    return (page.items ?? []).map((item) => item.nickname);
  }

  /** CS2 matches with a result. `from` and `to` are epoch milliseconds. */
  async matches(playerId: string, from: number, to: number): Promise<Match[]> {
    return this.#history(playerId, from, to, Infinity);
  }

  /** The player's latest `count` CS2 matches with a result, newest first. */
  async latestMatches(playerId: string, count: number, now: number): Promise<Match[]> {
    const matches = await this.#history(playerId, 0, now, count);
    return matches.sort((a, b) => b.finishedAt - a.finishedAt).slice(0, count);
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

  /** Fails with "not-found" when FACEIT has no stats for the match. */
  async matchDetails(matchId: string): Promise<MatchDetails> {
    const path = `/matches/${encodeURIComponent(matchId)}`;
    const [room, stats] = await Promise.all([this.#get<RawRoom>(path), this.#get<RawMatchStats>(`${path}/stats`)]);
    return parseMatchDetails(room, stats);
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
    const url = `${this.#baseUrl}${path}${search && `?${search}`}`;
    let response: Response;
    try {
      response = await this.#fetch(url, {
        headers: { Accept: 'application/json', ...(this.#apiKey && { Authorization: `Bearer ${this.#apiKey}` }) },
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
