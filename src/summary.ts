import { FaceitError, type Faceit, type Game, type Match, type Player } from './faceit.ts';
import type { EloSpan, Store } from './store.ts';
import { midnight } from './time.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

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
const TYPICAL_ELO_PER_MATCH = 29;

export interface Summary {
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
  /** Newest first. `games` is empty when FACEIT has no stats for the match. */
  matches: { id: string; finishedAt: number; won: boolean; games: Game[] }[];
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

async function findPlayer(faceit: Faceit, store: Store, nickname: string): Promise<Player> {
  const known = await store.playerByNickname(nickname, { ignoreCase: false });
  if (known) return faceit.playerById(known.id);
  try {
    return await faceit.playerByNickname(nickname);
  } catch (error) {
    const similar = await store.playerByNickname(nickname, { ignoreCase: true });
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
  store: Store,
  nickname: string,
  userId: string,
  periodName: PeriodName = 'today',
  now = Date.now(),
): Promise<Summary> {
  const player = await findPlayer(faceit, store, nickname);
  await store.recordElo([{ player, at: now }]);
  await store.recordLookup(userId, player.id, now);

  const period: Period = PERIODS[periodName];
  let cutoff: number;
  let latest: Match[] = [];
  if ('duration' in period) {
    cutoff = now - period.duration;
  } else if ('days' in period) {
    cutoff = midnight(now, period.days) - 1;
  } else {
    // Start just before the oldest of these matches finished.
    latest = await faceit.latestMatches(player.id, period.matches, now);
    const oldestMatch = latest[period.matches - 1] ?? latest.at(-1);
    cutoff = (oldestMatch?.finishedAt ?? now) - 1;
  }
  const spans = await store.spansAround(player.id, cutoff);
  if (spans.before && spans.before.lastSeen < cutoff - MAX_LOOKBACK) spans.before = undefined;
  const oldest = Math.min(cutoff, spans.before?.lastSeen ?? cutoff);
  // Reading a match history takes most of the 10 ms that Cloudflare allows, so avoid doing it twice.
  const reachesBack = (latest.at(-1)?.finishedAt ?? Infinity) <= oldest;
  const matches = reachesBack ? latest : await faceit.matches(player.id, oldest - MATCH_MARGIN, now);

  const recent = matches.filter((m) => m.finishedAt > cutoff).sort((a, b) => b.finishedAt - a.finishedAt);
  const games = recent.length > 0 ? await findGames(faceit, player.id, cutoff - MATCH_MARGIN, now) : new Map<string, Game[]>();
  const startElo = eloAt(cutoff, spans, matches);
  return {
    nickname: player.nickname,
    period: periodName,
    from: cutoff + 1,
    to: now,
    elo: player.elo,
    level: player.level,
    country: player.country,
    region: player.region,
    avatar: player.avatar,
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
