import { FaceitError, type Faceit, type Game, type Match, type Player } from './faceit.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A stretch of time during which every check returned the same Elo. Epoch milliseconds. */
export interface EloSpan {
  elo: number;
  firstSeen: number;
  lastSeen: number;
}

/** What a summary needs to remember. The bot keeps it in a database, the webpage in the browser. */
export interface SummaryStore {
  recordElo(player: Player, now: number): void;
  recordLookup(userId: string, playerId: string, now: number): void;
  playerByNickname(nickname: string, options: { ignoreCase: boolean }): { id: string } | undefined;
  /** The last span starting at or before `time`, and the first one starting after it. */
  spansAround(playerId: string, time: number): { before?: EloSpan; after?: EloSpan };
}

/** `days` starts at midnight that many days ago, so matches do not drop out one by one during the day. */
type Period = { label: string } & ({ duration: number } | { days: number } | { matches: number });

export const PERIODS = {
  today: { label: 'last 24 hours', duration: DAY },
  week: { label: 'last 7 days', days: 7 },
  month: { label: 'last 30 days', days: 30 },
  matches30: { label: 'last 30 matches', matches: 30 },
} satisfies Record<string, Period>;

export type PeriodName = keyof typeof PERIODS;

/** History may filter on start time, so ask for earlier matches and filter on finish time here. */
const MATCH_MARGIN = 6 * HOUR;
/** Saved Elo older than this is not worth fetching a long match history to verify. */
const MAX_LOOKBACK = 14 * DAY;
/** Average Elo won or lost per match, measured over 90 matches of three players in Nov 2026. */
export const TYPICAL_ELO_PER_MATCH = 29;

export interface Summary {
  playerId: string;
  nickname: string;
  period: PeriodName;
  /** Start and end of the period. */
  from: number;
  to: number;
  elo: number;
  level?: number;
  country?: string;
  region?: string;
  avatar?: string;
  steamId?: string;
  /** Newest first. `games` is empty when FACEIT has no stats for the match. */
  matches: (Match & { games: Game[] })[];
  eloChange: number;
  /** True when part of eloChange is worked out from results, because Elo was not saved yet. */
  estimated: boolean;
}

/**
 * Elo at `cutoff`, or undefined if unknown. A saved value taken at another moment still
 * holds if no match finished between that moment and the cutoff.
 */
export function eloAt(
  cutoff: number,
  spans: { before?: EloSpan; after?: EloSpan },
  matches: Match[],
): number | undefined {
  const { before, after } = spans;
  const playedBetween = (start: number, end: number) =>
    matches.some((m) => m.finishedAt > start && m.finishedAt <= end);
  if (before && (before.lastSeen >= cutoff || !playedBetween(before.lastSeen, cutoff))) return before.elo;
  if (after && !playedBetween(cutoff, after.firstSeen)) return after.elo;
  return undefined;
}

async function findPlayer(faceit: Faceit, store: SummaryStore, nickname: string): Promise<Player> {
  const known = store.playerByNickname(nickname, { ignoreCase: false });
  if (known) return faceit.playerById(known.id);
  try {
    return await faceit.playerByNickname(nickname);
  } catch (error) {
    const similar = store.playerByNickname(nickname, { ignoreCase: true });
    if (similar && error instanceof FaceitError && error.kind === 'not-found') {
      return faceit.playerById(similar.id);
    }
    throw error;
  }
}

/** Stats are an extra: without them the summary is still worth showing. */
async function findGames(faceit: Faceit, playerId: string, from: number, to: number): Promise<Map<string, Game[]>> {
  try {
    return await faceit.games(playerId, from, to);
  } catch (error) {
    console.error('Could not get match stats:', error);
    return new Map();
  }
}

/** Looks a player up, starts tracking them, and summarizes the chosen period. */
export async function summarize(
  faceit: Faceit,
  store: SummaryStore,
  nickname: string,
  userId: string,
  periodName: PeriodName = 'today',
  now = Date.now(),
): Promise<Summary> {
  const player = await findPlayer(faceit, store, nickname);
  store.recordElo(player, now);
  store.recordLookup(userId, player.id, now);

  const period: Period = PERIODS[periodName];
  let cutoff: number;
  if ('duration' in period) {
    cutoff = now - period.duration;
  } else if ('days' in period) {
    // Midnight on this computer's clock. Not a multiple of 24 hours when the clocks change.
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - period.days);
    cutoff = start.getTime() - 1;
  } else {
    // Start just before the oldest of these matches finished.
    const oldestMatch = (await faceit.latestMatches(player.id, period.matches, now)).at(-1);
    cutoff = (oldestMatch?.finishedAt ?? now) - 1;
  }
  const spans = store.spansAround(player.id, cutoff);
  if (spans.before && spans.before.lastSeen < cutoff - MAX_LOOKBACK) spans.before = undefined;
  const oldest = Math.min(cutoff, spans.before?.lastSeen ?? cutoff);
  const matches = await faceit.matches(player.id, oldest - MATCH_MARGIN, now);

  const recent = matches.filter((m) => m.finishedAt > cutoff).sort((a, b) => b.finishedAt - a.finishedAt);
  const games = recent.length > 0 ? await findGames(faceit, player.id, cutoff - MATCH_MARGIN, now) : new Map<string, Game[]>();
  const startElo = eloAt(cutoff, spans, matches);
  return {
    playerId: player.id,
    nickname: player.nickname,
    period: periodName,
    from: cutoff + 1,
    to: now,
    elo: player.elo,
    level: player.level,
    country: player.country,
    region: player.region,
    avatar: player.avatar,
    steamId: player.steamId,
    matches: recent.map((m) => ({ ...m, games: games.get(m.id) ?? [] })),
    eloChange: player.elo - (startElo ?? estimateStartElo(spans.after ?? { elo: player.elo, firstSeen: now }, recent)),
    estimated: startElo === undefined,
  };
}

/** Works back from the first Elo saved in the period, through the matches played before it. */
function estimateStartElo(saved: Pick<EloSpan, 'elo' | 'firstSeen'>, recent: Match[]): number {
  return recent
    .filter((m) => m.finishedAt <= saved.firstSeen)
    .reduce((elo, m) => elo + (m.won ? -TYPICAL_ELO_PER_MATCH : TYPICAL_ELO_PER_MATCH), saved.elo);
}
