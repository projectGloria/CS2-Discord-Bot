import { escapeMarkdown, type Card, type Text } from './discord.ts';
import type { Game } from './faceit.ts';
import { PERIODS, type Summary } from './summary.ts';
import { TIME_ZONE } from './time.ts';

/**
 * Emoji text by picture name: maps such as `de_nuke`, the `win` and `loss` badges, colored round counts such as
 * `win_13` and `loss_8`, FACEIT levels such as `level_4`, parts of Elo changes such as `minus_8`, `minus_last_7` and
 * `minus_end_16`, and `blank`, an invisible spacer.
 */
export type Icons = ReadonlyMap<string, string>;

const GREEN = 0x2ecc71;
const RED = 0xe74c3c;
const GRAY = 0x95a5a6;
/** With more matches than this, the card is wider, and they are also added up by map. */
const MAX_NARROW_MATCHES = 10;
const MAX_MAPS = 8;
/** Discord allows 4000 characters and 40 parts per message. Matches that do not fit go on a second card. */
const FIRST_CARD_MATCHES = 12;
const MAX_MATCHES = 30;
const NO_ICON = '🗺️';

/** One of these laughs at anyone who lost Elo. Add or remove GIF links as you like. */
export const CAT_GIFS = [
  'https://media.giphy.com/media/2g6sCTsSoVuSfSxK4W/200.gif',
  'https://media.giphy.com/media/LBb735fuQwRKAVzN23/200.gif',
  'https://media.giphy.com/media/D3umcr3d38kLfCpfAL/200.gif',
  'https://media.giphy.com/media/xkXd1o8jBkpcig5hNH/200.gif',
  'https://media.giphy.com/media/CHBm6a9o3A1H4VSUoq/200.gif',
];

/** Discord can only color text inside an `ansi` code block. */
const codeBlock = (text: string) => ['```ansi', text, '```'].join('\n');
const bold = (text: string) => `\u001b[1;37m${text}\u001b[0m`;

/**
 * Discord cannot color normal text, and a picture such as the cat cannot go inside a code block. So the colored number
 * is made of icons with two characters each: "-87" is "-8" and "7 ", and "-116" is "-1" and "16".
 */
function eloNumber(change: number, icons: Icons): string {
  const sign = change > 0 ? 'plus' : 'minus';
  const [first, ...rest] = String(Math.abs(change));
  const end = rest.length === 0 ? '' : icons.get(`${sign}_${rest.length === 1 ? 'last' : 'end'}_${rest.join('')}`);
  const start = icons.get(`${sign}_${first}`);
  return start === undefined || end === undefined ? `${change > 0 ? '+' : ''}${change}` : start + end;
}

/** Three lines, to be about as tall as the cat beside them. */
function eloText(s: Summary, icons: Icons): string {
  const fromTo = `${s.elo - s.eloChange} → ${s.elo}${s.estimated ? ' (estimated)' : ''}`;
  return `**Elo change**\n## ${eloNumber(s.eloChange, icons)}\n-# ${fromTo}`;
}

/** Turns "ee" into the flag emoji, which is the same two letters from a special alphabet. */
function flag(country = ''): string {
  if (!/^[a-z]{2}$/i.test(country)) return '';
  return String.fromCodePoint(...[...country.toUpperCase()].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

// Making these is slow, so they are only made once.
const dayFormat = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, day: 'numeric', month: 'short' });
const yearFormat = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric' });

/** Such as "4 Dec". */
const shortDate = (time: number) => dayFormat.format(time).replace('Sept', 'Sep');

/** Such as "27 Nov - 4 Dec", with years only when they differ. */
function dateRange(from: number, to: number): string {
  const sameYear = yearFormat.format(from) === yearFormat.format(to);
  const date = (time: number) => `${dayFormat.format(time)}${sameYear ? '' : ` ${yearFormat.format(time)}`}`;
  const [start, end] = [date(from), date(to)];
  return start === end ? start : `${start} - ${end}`;
}

const sum = (games: Game[], value: (game: Game) => number) => games.reduce((total, g) => total + value(g), 0);
const killsPerDeath = (games: Game[]) =>
  (sum(games, (g) => g.kills) / Math.max(1, sum(games, (g) => g.deaths))).toFixed(2);
const damagePerRound = (games: Game[]) =>
  Math.round(sum(games, (g) => g.adr * g.rounds) / Math.max(1, sum(games, (g) => g.rounds)));
const percent = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;
const headshots = (games: Game[]) => percent(sum(games, (g) => g.headshots), sum(games, (g) => g.kills));

/** Equal-width text, so the columns of different rows line up. Its spaces are ones Discord cannot collapse. */
const row = (text: string) => `\`${text.replaceAll(' ', ' ')}\``;

/**
 * Discord cannot center text or make columns outside a box, so titles are placed with spaces of known widths.
 * All widths are in "em" (1 = the font size), measured in Discord's own fonts.
 */
const ICON_WIDTH = 1.375;
const SPACE_WIDTH = 0.22;
const ROW_PADDING = 0.24;
const ROW_LETTER_WIDTH = 0.51;
const TITLE_WIDTHS: Record<string, number> = {
  'Matches': 3.83,
  'By map': 3.22,
  [`Latest ${MAX_MATCHES} matches`]: 8.26,
  'Earlier matches': 7.04,
};
const COLUMN_WIDTHS = { 'Score': 2.44, 'Map': 1.9, 'K/D/A': 2.7, 'ADR': 1.93, 'W': 0.82, 'L': 0.56, 'K/D': 1.7, 'Win': 1.57, 'HS': 1.23, 'Date': 2.06 };
const DIGIT_WIDTHS = [0.585, 0.356, 0.52, 0.547, 0.557, 0.537, 0.536, 0.459, 0.529, 0.536];
const COLON_WIDTH = 0.242;
/** From the colored rounds to the map icon, such as ":13". */
const OPPONENT_WIDTH = 2;

/** Titles of the columns in a `row`, with the letter where each one ends. */
type Columns = [title: keyof typeof COLUMN_WIDTHS, end: number][];

/**
 * Discord makes a card as wide as its widest part, up to 600 pixels. The narrow lists are about 290 pixels wide, and the
 * wide ones 500.
 * Phones have no room for the wide layout, so it is only for long lists.
 */
interface Layout {
  wide: boolean;
  /** Letters per column of the totals. */
  totalsColumn: number;
  center: number;
  /** Extra space on both sides of the score. */
  scoreGap: number;
  matchColumns: Columns;
}
const NARROW: Layout = {
  wide: false,
  totalsColumn: 12,
  center: 10.46,
  scoreGap: 0,
  matchColumns: [['K/D/A', 17], ['K/D', 22], ['ADR', 27]],
};
const WIDE: Layout = {
  wide: true,
  totalsColumn: 21,
  center: 17.87,
  scoreGap: 2,
  matchColumns: [['K/D/A', 19], ['K/D', 26], ['ADR', 32], ['HS', 39], ['Date', 48]],
};
const MAP_COLUMNS: Columns = [['W', 18], ['L', 26], ['Win', 36], ['K/D', 46], ['ADR', 55], ['HS', 65]];
const ICON_AND_SPACE = ICON_WIDTH + SPACE_WIDTH;
const MAP_ROW_GAP = 0.25;
const MAP_ROW_START = ICON_AND_SPACE + MAP_ROW_GAP + ROW_PADDING;
const matchRowStart = (layout: Layout) =>
  ICON_AND_SPACE + ICON_WIDTH + OPPONENT_WIDTH + 2 * layout.scoreGap + ICON_AND_SPACE + ROW_PADDING;

/** Invisible characters that together are about this wide. */
function gap(width: number): string {
  let left = Math.round(width * 16) / 16;
  let text = '';
  for (const [space, size] of [[' ', 1], [' ', 0.5], [' ', 0.25], [' ', 0.0625]] as const) {
    const count = Math.max(0, Math.floor(left / size));
    text += space.repeat(count);
    left -= count * size;
  }
  return text;
}

/** A centered title, and the column titles below it. */
function listTitle(title: string, list: 'maps' | 'matches', layout: Layout, icons: Icons): string {
  const [rowStart, columns] =
    list === 'maps' ? [MAP_ROW_START, MAP_COLUMNS] : [matchRowStart(layout), layout.matchColumns];
  // Discord removes spaces at the start, so both lines start with an invisible icon.
  const blank = icons.get('blank') ?? '⬛';
  let line = blank;
  let position = ICON_WIDTH;
  const add = (name: keyof typeof COLUMN_WIDTHS, start: number) => {
    line += gap(start - position) + name;
    position = start + COLUMN_WIDTHS[name];
  };
  if (list === 'matches') add('Score', ICON_AND_SPACE + layout.scoreGap);
  add('Map', rowStart);
  for (const [name, end] of columns) add(name, rowStart + end * ROW_LETTER_WIDTH - COLUMN_WIDTHS[name]);
  return `${blank}${gap(layout.center - (TITLE_WIDTHS[title] ?? 0) / 2 - ICON_WIDTH)}**${title}**\n${line}`;
}

/** `de_dust2` becomes `Dust 2`, padded to the longest usual name. */
function mapName(map: string): string {
  const name = map.replace(/^[a-z]+_/, '').replace(/(\d+)$/, ' $1').replaceAll('_', ' ');
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`.padEnd(8);
}

/** A map's name and its numbers, each ending where its column does. */
const cells = (map: string, values: string[], columns: Columns) =>
  values.reduce((text, value, i) => text + value.padStart((columns[i]?.[1] ?? 0) - text.length), mapName(map));

/** A green or red round count and the opponent's, such as "8:13". Always equally wide. */
function scoreText(g: Game, icons: Icons): string {
  const own =
    icons.get(`${g.won ? 'win' : 'loss'}_${g.roundsWon}`) ?? `${g.roundsWon < 10 ? gap(0.5625) : ''}**${g.roundsWon}**`;
  const opponent = String(g.rounds - g.roundsWon);
  const width = [...opponent].reduce((total, digit) => total + (DIGIT_WIDTHS[Number(digit)] ?? 0), 0);
  const colonGap = 0.25;
  return `${own}${gap(colonGap)}:${gap(colonGap)}${opponent}${gap(OPPONENT_WIDTH - 2 * colonGap - COLON_WIDTH - width)}`;
}

function matchLines(matches: Summary['matches'], layout: Layout, icons: Icons): string[] {
  const rowLength = layout.matchColumns.at(-1)?.[1] ?? 0;
  const badge = (won: boolean) => (won ? (icons.get('win') ?? '🟩') : (icons.get('loss') ?? '🟥'));
  return matches.flatMap(({ id, finishedAt, won, games }) => {
    const date = layout.wide ? shortDate(finishedAt) : '';
    const space = gap(layout.scoreGap);
    // Discord deletes every other kind of space from links, and does not collapse ordinary ones in code.
    const link = (text: string) => `[\`${text}\`](https://faceit.com/en/cs2/room/${encodeURIComponent(id)})`;
    return games.length === 0
      ? [
          `${badge(won)} ${space}${icons.get('blank') ?? '⬛'}${gap(OPPONENT_WIDTH)}${space}${NO_ICON} ` +
            link('No details'.padEnd(rowLength - date.length) + date),
        ]
      : games.map((g) => {
          const kda = `${g.kills}/${g.deaths}/${g.assists}`;
          const values = [kda, killsPerDeath([g]), String(Math.round(g.adr)), ...(layout.wide ? [headshots([g]), date] : [])];
          const stats = link(cells(g.map, values, layout.matchColumns));
          return `${badge(g.won)} ${space}${scoreText(g, icons)}${space}${icons.get(g.map) ?? NO_ICON} ${stats}`;
        });
  });
}

/** One line per map, most played first. */
function mapLines(games: Game[], icons: Icons): string[] {
  return [...Map.groupBy(games, (g) => g.map)]
    .sort(([, a], [, b]) => b.length - a.length)
    .map(([map, played]) => {
      const won = played.filter((g) => g.won).length;
      const values = [
        `${won}W`,
        `${played.length - won}L`,
        percent(won, played.length),
        killsPerDeath(played),
        String(damagePerRound(played)),
        headshots(played),
      ];
      return `${icons.get(map) ?? NO_ICON} ${gap(MAP_ROW_GAP)}${row(cells(map, values, MAP_COLUMNS))}`;
    });
}

/** Labels with their values below, three per row. */
function totals(s: Summary, games: Game[], layout: Layout): string {
  const played = s.matches.length;
  const won = s.matches.filter((m) => m.won).length;
  const columns = (cells: string[]) => cells.map((cell) => cell.padEnd(layout.totalsColumn)).join('').trimEnd();
  const lines = [
    columns(['Played', 'Won / Lost', 'Win rate']),
    bold(columns([String(played), `${won} / ${played - won}`, percent(won, played)])),
  ];
  if (games.length > 0) {
    lines.push(
      '',
      columns(['K/D', 'ADR', 'Headshots']),
      bold(columns([killsPerDeath(games), String(damagePerRound(games)), headshots(games)])),
    );
  }
  return codeBlock(lines.join('\n'));
}

const textPart = (content: string): Text => ({ type: 10, content });

/** Adds text, with a picture to its right if there is one. A picture description would put an "ALT" badge on it. */
function addText(card: Card, content: string, picture?: string): void {
  const text = textPart(content);
  card.components.push(
    picture ? { type: 9, components: [text], accessory: { type: 11, media: { url: picture } } } : text,
  );
}

const addSeparator = (card: Card) => card.components.push({ type: 14 });

/** Adds a list. Each line is its own part, because Discord puts a small gap between parts. */
const addList = (card: Card, title: string, lines: string[]) =>
  card.components.push(...[title, ...lines].map(textPart));

/** The reply to /faceit: one or two cards, each for its own message, colored by whether Elo went up or down. */
export function summaryCards(s: Summary, icons: Icons, random = Math.random): Card[] {
  const period = PERIODS[s.period].label;
  const profile = `https://www.faceit.com/en/players/${encodeURIComponent(s.nickname)}`;
  const level = s.level ? (icons.get(`level_${s.level}`) ?? `Level ${s.level}`) : '';
  const details = [flag(s.country), escapeMarkdown(s.region ?? ''), level, `**${s.elo}**`].filter(Boolean).join(gap(0.75));
  const color = s.eloChange > 0 ? GREEN : s.eloChange < 0 ? RED : GRAY;
  const newCard = (): Card => ({ type: 17, accent_color: color, components: [] });
  const card = newCard();
  addText(
    card,
    [
      // Discord has one text size per line, so these are below the name to be smaller than it.
      `# [${escapeMarkdown(s.nickname)}](${profile})`,
      details,
      `**${period.charAt(0).toUpperCase()}${period.slice(1)}** · ${dateRange(s.from, s.to)}`,
    ].join('\n'),
    s.avatar,
  );
  if (s.matches.length === 0) {
    addText(card, '### No matches');
    return [{ ...card, accent_color: GRAY }];
  }

  addSeparator(card);
  const cat = CAT_GIFS[Math.floor(random() * CAT_GIFS.length)];
  addText(card, eloText(s, icons), s.eloChange < 0 ? cat : undefined);
  addSeparator(card);
  const games = s.matches.flatMap((m) => m.games);
  const layout = games.length > MAX_NARROW_MATCHES ? WIDE : NARROW;
  addText(card, totals(s, games, layout));
  if (layout.wide) {
    addSeparator(card);
    addList(card, listTitle('By map', 'maps', layout, icons), mapLines(games, icons).slice(0, MAX_MAPS));
  }
  const lines = matchLines(s.matches, layout, icons);
  const matchTitle = (title: string) => listTitle(title, 'matches', layout, icons);
  const title = lines.length > MAX_MATCHES ? `Latest ${MAX_MATCHES} matches` : 'Matches';
  addSeparator(card);
  addList(card, matchTitle(title), lines.slice(0, FIRST_CARD_MATCHES));
  const cards = [card];
  const earlier = lines.slice(FIRST_CARD_MATCHES, MAX_MATCHES);
  if (earlier.length > 0) {
    const second = newCard();
    addList(second, matchTitle('Earlier matches'), earlier);
    cards.push(second);
  }
  return cards;
}
