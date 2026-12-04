import type { Game, Teammate } from '../src/faceit.ts';
import {
  CAT_GIFS,
  damagePerRound,
  dateRange,
  headshots,
  killsPerDeath,
  mapName,
  percent,
  shortDate,
} from '../src/format.ts';
import { TYPICAL_ELO_PER_MATCH, type PeriodName, type Summary } from '../src/summary.ts';
import { COUNT_MS, countUp } from './count-up.ts';
import { h } from './dom.ts';
import { FRIENDS } from './friends.ts';
import { levelProgress } from './levels.ts';

/** Maps with a picture in assets/maps. */
export const MAP_ICONS = new Set(
  ['ancient', 'anubis', 'cache', 'dust2', 'inferno', 'mirage', 'nuke', 'overpass', 'train', 'vertigo'].map(
    (name) => `de_${name}`,
  ),
);
/** Winning 13:0 fills the chart. */
const FULL_MARGIN = 13;
/** The bars grow one after another, the last one starting this much after the first. */
const STAGGER_MS = 400;

/** One game, or a match without details. */
interface Played {
  matchId: string;
  finishedAt: number;
  won: boolean;
  /** Friends on the same team, always in the same order. */
  friends: Teammate[];
  game?: Game;
}

export const matchUrl = (id: string) => `https://www.faceit.com/en/cs2/room/${encodeURIComponent(id)}`;
/** Opens the match over the page. In a new tab, it opens on FACEIT. */
const matchLink = (id: string) => ({ href: matchUrl(id), 'data-match': id, ...newTab });
/** Looks the player up on this page. */
export const playerUrl = (player: string, period?: PeriodName) =>
  `?${new URLSearchParams({ player, ...(period && { period }) })}`;
const score = (g: Game) => `${g.roundsWon}:${g.rounds - g.roundsWon}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
export const newTab = { target: '_blank', rel: 'noopener' };

export const mapIcon = (map = '') =>
  MAP_ICONS.has(map)
    ? h('img', { class: 'map-icon', src: `assets/maps/${map}.png`, alt: '' })
    : h('span', { class: 'map-icon' });

export const levelIcon = (level = 0, size: number) =>
  level >= 1 &&
  level <= 10 &&
  h('img', { src: `assets/levels/level_${level}.png`, alt: `Level ${level}`, width: String(size), height: String(size) });

const mapLabel = (map: string, ...extra: HTMLElement[]) =>
  h('span', { class: 'map' }, mapIcon(map), mapName(map), ...extra);

/** Friends' pictures, with how often they played along if `times` is given. Each opens that friend's page. */
function friendLinks(friends: Teammate[], period: PeriodName, times?: (friend: Teammate) => number): HTMLElement {
  const links = friends.map((friend) => {
    const count = times?.(friend);
    const label = count === undefined ? `With ${friend.nickname}` : `With ${friend.nickname}: ${count}`;
    return h(
      'a',
      { href: playerUrl(friend.nickname, period), title: label, 'aria-label': label },
      friend.avatar
        ? h('img', { src: friend.avatar, alt: '', referrerpolicy: 'no-referrer' })
        : h('span', {}, friend.nickname.charAt(0).toUpperCase()),
      count !== undefined && String(count),
    );
  });
  return h('span', { class: 'friends' }, ...links);
}

const friendsIn = (teammates: Teammate[] = []) =>
  FRIENDS.flatMap((id) => teammates.find((mate) => mate.id === id) ?? []);

function countryName(code = ''): string | undefined {
  try {
    return new Intl.DisplayNames('en', { type: 'region' }).of(code.toUpperCase());
  } catch {
    return undefined;
  }
}

/** Shown at the end of the profile, after the level. */
function eloChange(s: Summary): HTMLElement {
  const mood = s.eloChange > 0 ? 'up' : s.eloChange < 0 ? 'down' : 'even';
  const cat = CAT_GIFS[Math.floor(Math.random() * CAT_GIFS.length)];
  return h(
    'div',
    { class: `change ${mood}` },
    mood === 'down' && cat !== undefined && h('img', { class: 'cat', src: cat, alt: 'A cat laughing at the lost Elo' }),
    h(
      'div',
      {},
      h('p', { class: 'when' }, `Elo change, ${dateRange(s.from, s.to)}`),
      h(
        'div',
        { class: 'amount' },
        countUp(h('p', { class: 'number' }), s.eloChange, signed),
        h('p', { class: 'from-to' }, `${s.elo - s.eloChange} → ${s.elo}`),
      ),
      s.estimated && h('p', { class: 'estimate' }, `Estimated at ${TYPICAL_ELO_PER_MATCH} Elo a match`),
    ),
  );
}

function iconLink(icon: 'steam' | 'faceit', label: string, href: string): HTMLElement {
  return h('a', { class: icon, href, title: label, 'aria-label': label, ...newTab });
}

function profile(s: Summary): HTMLElement {
  const progress = levelProgress(s.elo);
  const bar = h('span', { class: 'level-bar' }, h('span'));
  bar.style.setProperty('--share', String(progress?.share ?? 1));
  const url = `https://www.faceit.com/en/players/${encodeURIComponent(s.nickname)}`;
  return h(
    'header',
    { class: 'profile' },
    h(
      'div',
      {},
      s.avatar
        ? h('img', { class: 'avatar', src: s.avatar, alt: '', referrerpolicy: 'no-referrer' })
        : h('span', { class: 'avatar', 'aria-hidden': 'true' }, s.nickname.charAt(0).toUpperCase()),
      h(
        'div',
        { class: 'links' },
        s.steamId !== undefined &&
          iconLink('steam', 'Steam profile', `https://steamcommunity.com/profiles/${s.steamId}`),
        iconLink('faceit', 'FACEIT profile', url),
      ),
    ),
    h(
      'div',
      { class: 'who' },
      h('h1', {}, h('a', { href: url, ...newTab }, s.nickname)),
      h('p', {}, [countryName(s.country), s.region].filter(Boolean).join(', ')),
    ),
    h(
      'div',
      { class: 'level' },
      levelIcon(s.level, 56),
      h(
        'div',
        {},
        h('p', { class: 'elo' }, String(s.elo), h('span', {}, ' Elo')),
        bar,
        h('p', { class: 'next' }, progress ? `${progress.missing} Elo to level ${progress.next}` : 'Highest level'),
      ),
    ),
    s.matches.length > 0 && eloChange(s),
  );
}

function totals(s: Summary, games: Game[]): HTMLElement {
  const played = s.matches.length;
  const won = s.matches.filter((m) => m.won).length;
  const cells: [label: string, value: string][] = [
    ['Played', String(played)],
    ['Won / lost', `${won} / ${played - won}`],
    ['Win rate', percent(won, played)],
  ];
  if (games.length > 0) {
    cells.push(['K/D', killsPerDeath(games)], ['ADR', String(damagePerRound(games))], ['Headshots', headshots(games)]);
  }
  return h(
    'dl',
    { class: 'totals' },
    ...cells.map(([label, value]) => h('div', {}, h('dt', {}, label), h('dd', {}, value))),
  );
}

/** One bar per game, newest first: up for a win, down for a loss, as long as the round difference. */
function roundChart(played: Played[]): HTMLElement {
  const hint = 'Newest on the left. Click a bar to open the match.';
  const caption = h('p', { class: 'caption' }, hint);
  const bars = played.map(({ matchId, finishedAt, won, game }, i) => {
    const result = won ? 'Won' : 'Lost';
    const text = game
      ? `${result} ${score(game)} on ${mapName(game.map)}, ${shortDate(finishedAt)}. ` +
        `${game.kills}/${game.deaths}/${game.assists}, ${Math.round(game.adr)} ADR`
      : `${result}, ${shortDate(finishedAt)}. No details`;
    const margin = game ? Math.abs(2 * game.roundsWon - game.rounds) : 0;
    const delay = (i / played.length) * STAGGER_MS;
    const bar = h(
      'a',
      { class: won ? 'won' : 'lost', 'aria-label': text, ...matchLink(matchId) },
      h('span', { class: 'bar' }, game && countUp(h('span'), won ? margin : -margin, signed, delay)),
      mapIcon(game?.map),
      game &&
        h(
          'span',
          { class: 'score' },
          h('span', {}, String(game.roundsWon)),
          h('span', {}, String(game.rounds - game.roundsWon)),
        ),
    );
    bar.style.setProperty('--delay', `${delay}ms`);
    bar.style.setProperty('--size', String(Math.min(1, margin / FULL_MARGIN)));
    for (const event of ['pointerenter', 'focus']) bar.addEventListener(event, () => (caption.textContent = text));
    return bar;
  });
  const chart = h('div', { class: 'rounds' }, ...bars);
  chart.style.setProperty('--grow', `${COUNT_MS}ms`);
  chart.addEventListener('pointerleave', () => (caption.textContent = hint));
  return h(
    'section',
    {},
    h('h2', {}, 'Rounds won or lost by'),
    h(
      'div',
      { class: 'chart' },
      h(
        'div',
        { class: 'axis', 'aria-hidden': 'true' },
        h('span', {}, `+${FULL_MARGIN}`),
        h('span', {}, '0'),
        h('span', {}, `−${FULL_MARGIN}`),
      ),
      h('div', { class: 'chart-scroll' }, chart),
    ),
    caption,
  );
}

/** "wide" columns are left out on phones, "extra" ones on tablets too. Columns are aligned right unless "left". */
export type Column = [title: Node | string, kind?: 'left' | 'wide' | 'extra'];

export function table(title: Node | string, kind: string, columns: Column[], rows: (Node | string)[][]): HTMLElement {
  return h(
    'section',
    {},
    h('h2', {}, title),
    h(
      'table',
      { class: kind },
      h('thead', {}, h('tr', {}, ...columns.map(([name, kind]) => h('th', { scope: 'col', class: kind }, name)))),
      h(
        'tbody',
        {},
        ...rows.map((cells) => h('tr', {}, ...cells.map((cell, i) => h('td', { class: columns[i]?.[1] }, cell)))),
      ),
    ),
  );
}

/** Most played first. */
function mapTable(all: Played[], period: PeriodName): HTMLElement {
  const rows = [...Map.groupBy(all.filter((p) => p.game), (p) => p.game!.map)]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([map, matches]) => {
      const played = matches.flatMap((m) => m.game ?? []);
      const mates = matches.flatMap((m) => m.friends);
      const won = played.filter((g) => g.won).length;
      const roundsWon = played.reduce((sum, g) => sum + g.roundsWon, 0);
      const rounds = played.reduce((sum, g) => sum + g.rounds, 0);
      const share = h('span', { class: 'share' }, h('span'));
      share.style.setProperty('--share', String(won / played.length));
      return [
        h(
          'div',
          { class: 'map-cell' },
          mapLabel(map, h('span', { class: 'times', title: 'Times played' }, `×${played.length}`)),
          friendLinks(friendsIn(mates), period, ({ id }) => mates.filter((mate) => mate.id === id).length),
        ),
        `${won} / ${played.length - won}`,
        `${roundsWon} / ${rounds - roundsWon}`,
        h('span', { class: 'win-rate' }, share, percent(won, played.length)),
        killsPerDeath(played),
        String(damagePerRound(played)),
        headshots(played),
      ];
    });
  const columns: Column[] = [
    ['Map', 'left'],
    ['W / L'],
    ['Rounds'],
    ['Win rate'],
    ['K/D'],
    ['ADR', 'wide'],
    ['HS', 'wide'],
  ];
  return table('By map', 'maps', columns, rows);
}

/** Kills, deaths and assists, each in its own column so they line up from row to row. */
export const killLine = (...parts: [kills: string, deaths: string, assists: string]) =>
  h('span', { class: 'kda' }, ...parts.flatMap((part, i) => [i > 0 && h('i', {}, '/'), h('span', {}, part)]));

function matchTable(played: Played[], period: PeriodName): HTMLElement {
  const rows = played.map(({ matchId, finishedAt, won, friends, game }) => [
    h(
      'a',
      { class: `result ${won ? 'won' : 'lost'}`, ...matchLink(matchId) },
      h('b', {}, won ? 'Win' : 'Loss'),
      game ? ` ${score(game)}` : '',
    ),
    h('div', { class: 'map-cell' }, game ? mapLabel(game.map) : 'No details', friendLinks(friends, period)),
    ...(game
      ? [
          killLine(String(game.kills), String(game.deaths), String(game.assists)),
          killsPerDeath([game]),
          String(Math.round(game.adr)),
          headshots([game]),
        ]
      : ['', '', '', '']),
    shortDate(finishedAt),
  ]);
  const columns: Column[] = [
    ['Result', 'left'],
    ['Map', 'left'],
    [killLine('K', 'D', 'A')],
    ['K/D', 'wide'],
    ['ADR'],
    ['HS', 'wide'],
    ['Date'],
  ];
  return table('Matches', 'matches', columns, rows);
}

/** Everything about a player, with the period choice between who they are and how they did. */
export function summaryView(s: Summary, periods: HTMLElement): HTMLElement[] {
  if (s.matches.length === 0) {
    const nothing = h('p', { class: 'nothing' }, 'No matches in this period');
    return [profile(s), periods, nothing];
  }
  const played = s.matches.flatMap<Played>(({ id, finishedAt, won, teammates, games }) => {
    const match = { matchId: id, finishedAt, won, friends: friendsIn(teammates) };
    return games.length === 0 ? [match] : games.map((game) => ({ ...match, won: game.won, game }));
  });
  const games = s.matches.flatMap((m) => m.games);
  return [
    profile(s),
    periods,
    totals(s, games),
    matchTable(played, s.period),
    ...(games.length > 0 ? [roundChart(played), mapTable(played, s.period)] : []),
  ];
}
