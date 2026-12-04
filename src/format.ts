/** Wording and math shared by the Discord card and the webpage. */
import type { Game } from './faceit.ts';

/** One of these laughs at anyone who lost Elo. Add or remove GIF links as you like. */
export const CAT_GIFS = [
  'https://media.giphy.com/media/2g6sCTsSoVuSfSxK4W/200.gif',
  'https://media.giphy.com/media/LBb735fuQwRKAVzN23/200.gif',
  'https://media.giphy.com/media/D3umcr3d38kLfCpfAL/200.gif',
  'https://media.giphy.com/media/xkXd1o8jBkpcig5hNH/200.gif',
  'https://media.giphy.com/media/CHBm6a9o3A1H4VSUoq/200.gif',
];

/** Such as "4 Dec". */
export const shortDate = (time: number) =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(time).replace('Sept', 'Sep');

/** Such as "27 Nov - 4 Dec", with years only when they differ. */
export function dateRange(from: number, to: number): string {
  const sameYear = new Date(from).getFullYear() === new Date(to).getFullYear();
  const format = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: sameYear ? undefined : 'numeric',
  });
  const [start, end] = [format.format(from), format.format(to)];
  return start === end ? start : `${start} - ${end}`;
}

const sum = <T>(games: T[], value: (game: T) => number) => games.reduce((total, g) => total + value(g), 0);
export const killsPerDeath = (games: Pick<Game, 'kills' | 'deaths'>[]) =>
  (sum(games, (g) => g.kills) / Math.max(1, sum(games, (g) => g.deaths))).toFixed(2);
export const damagePerRound = (games: Game[]) =>
  Math.round(sum(games, (g) => g.adr * g.rounds) / Math.max(1, sum(games, (g) => g.rounds)));
export const percent = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;
export const headshots = (games: Pick<Game, 'headshots' | 'kills'>[]) => percent(sum(games, (g) => g.headshots), sum(games, (g) => g.kills));

/** `de_dust2` becomes `Dust 2`. */
export function mapName(map: string): string {
  const name = map.replace(/^[a-z]+_/, '').replace(/(\d+)$/, ' $1').replaceAll('_', ' ');
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}
