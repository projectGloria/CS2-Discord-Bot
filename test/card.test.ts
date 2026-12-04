import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summaryCards } from '../src/card.ts';
import type { Game } from '../src/faceit.ts';
import { CAT_GIFS } from '../src/format.ts';
import type { Summary } from '../src/summary.ts';

const icons = new Map([
  ['de_dust2', '<:de_dust2:1234567890123456789>'],
  ['blank', '<:blank:1>'],
  ['win', '<:win:1>'],
  ['level_4', '<:level_4:1>'],
  ['loss', '<:loss:1>'],
  ['win_13', '<:win_13:1>'],
  ['minus_2', '<:minus_2:1>'],
  ['minus_last_9', '<:minus_last_9:1>'],
]);
const lost: Game = {
  map: 'de_cache', won: false, roundsWon: 5, rounds: 18, kills: 13, deaths: 18, assists: 3, headshots: 5, adr: 75.1,
};
const won: Game = { ...lost, map: 'de_dust2', won: true, roundsWon: 13, rounds: 22, kills: 9, deaths: 15, adr: 102 };
const base: Summary = {
  playerId: 'a',
  nickname: 'a_b_',
  period: 'week',
  from: new Date(2026, 10, 27).getTime(),
  to: new Date(2026, 11, 4, 2).getTime(),
  elo: 1043,
  level: 4,
  country: 'ee',
  region: 'EU',
  matches: [
    { id: '1-a', finishedAt: new Date(2026, 10, 14).getTime(), won: false, games: [lost] },
    { id: '1-b', finishedAt: new Date(2026, 10, 14).getTime(), won: true, games: [won] },
    { id: '1-c', finishedAt: new Date(2026, 10, 14).getTime(), won: false, games: [] },
  ],
  eloChange: -29,
  estimated: true,
};

interface Part {
  content?: string;
  components?: Part[];
  accessory?: { media: { url: string } };
}

/** Each card's texts in order, its pictures, and how many parts Discord counts. */
const renderAll = (summary: Summary) => summaryCards(summary, icons, () => 0).map((c) => read(c.toJSON()));

function render(summary: Summary) {
  const [card, ...more] = renderAll(summary);
  assert.ok(card);
  assert.equal(more.length, 0);
  return card;
}

function read(card: unknown) {
  const texts: string[] = [];
  const pictures: string[] = [];
  let parts = 0;
  const visit = (part: Part) => {
    parts += part.accessory ? 2 : 1;
    // Spaces that only place titles count as one.
    if (part.content) texts.push(part.content.replace(/[\u2002-\u200a]+/g, ' ').replaceAll(' ', ' '));
    if (part.accessory) pictures.push(part.accessory.media.url);
    part.components?.forEach(visit);
  };
  visit(card as Part);
  return { texts, pictures, parts };
}

test('a loss shows a cat, and the name and matches are links', () => {
  const { texts, pictures } = render({ ...base, avatar: 'https://example.com/me.png' });
  assert.deepEqual(pictures, ['https://example.com/me.png', CAT_GIFS[0]]);
  assert.equal(
    texts[0],
    '# [a\\_b\\_](https://www.faceit.com/en/players/a_b_)\n🇪🇪 EU <:level_4:1> **1043**\n' +
      '**Last 7 days** · 27 Nov - 4 Dec',
  );
  assert.equal(texts[1], '**Elo change**\n## <:minus_2:1><:minus_last_9:1>\n-# 1072 → 1043 (estimated)');
  assert.match(texts[2] ?? '', /3 {11}1 \/ 2 {7}33%/);
  assert.deepEqual(texts.slice(3), [
    '<:blank:1> **Matches**\n<:blank:1> Score Map K/D/A K/D ADR',
    '<:loss:1>  **5** : 13 🗺️ [`Cache     13/18/3 0.72   75`](https://faceit.com/en/cs2/room/1-a)',
    '<:win:1> <:win_13:1> : 9 <:de_dust2:1234567890123456789> [`Dust 2     9/15/3 0.60  102`](https://faceit.com/en/cs2/room/1-b)',
    '<:loss:1> <:blank:1> 🗺️ [`No details                 `](https://faceit.com/en/cs2/room/1-c)',
  ]);
});

test('a gain has no cat, and many matches are added up by map', () => {
  const matches = [...Array(20).fill({ id: '1-b', finishedAt: new Date(2026, 10, 14).getTime(), won: true, games: [won] }), ...Array(10).fill({ id: '1-a', finishedAt: new Date(2026, 10, 14).getTime(), won: false, games: [lost] })];
  const summary = { ...base, matches, eloChange: 30, estimated: false };
  const [first, second, ...more] = renderAll(summary);
  assert.ok(first && second);
  assert.equal(more.length, 0);
  assert.deepEqual(first.pictures, []);
  assert.equal(first.texts[1], '**Elo change**\n## +30\n-# 1013 → 1043');
  assert.deepEqual(first.texts.slice(3, 7), [
    '<:blank:1> **By map**\n<:blank:1> Map W L Win K/D ADR HS',
    '<:de_dust2:1234567890123456789>  `Dust 2         20W      0L      100%      0.60      102       56%`',
    '🗺️  `Cache           0W     10L        0%      0.72       75       38%`',
    '<:blank:1> **Matches**\n<:blank:1> Score Map K/D/A K/D ADR HS Date',
  ]);
  assert.equal(first.texts.length, 7 + 12);
  assert.match(first.texts[7] ?? '', /`Dust 2       9\/15\/3   0\.60   102    56%   14 Nov`/);
  assert.equal(second.texts[0], '<:blank:1> **Earlier matches**\n<:blank:1> Score Map K/D/A K/D ADR HS Date');
  assert.equal(second.texts.length, 1 + 18);

  const longer = renderAll({ ...summary, matches: [...matches, ...matches] });
  assert.match(longer[0]?.texts[6] ?? '', /\*\*Latest 30 matches\*\*/);
  assert.deepEqual(longer.map((c) => c.texts.length), [19, 19]);
});

test('the largest cards stay within the Discord limits', () => {
  const id = '1234567890123456789';
  const maps = ['de_overpass', 'de_mirage', 'de_inferno', 'de_ancient', 'de_anubis', 'de_vertigo', 'de_dust2', 'de_train', 'de_cache'];
  const names = [...maps, 'blank', 'loss', 'loss_11', 'level_10', 'minus_1', 'minus_end_16'];
  const realIcons = new Map(names.map((name) => [name, `<:_:${id}>`]));
  const matches = Array.from({ length: 50 }, (_, i) => ({
    id: '1-b455767c-13f8-4c1e-bae4-698e490c82f7',
    finishedAt: new Date(2026, 10, 14).getTime(),
    won: false,
    games: [{ ...lost, map: i < 30 ? 'de_overpass' : (maps[i % 9] ?? ''), roundsWon: 11, rounds: 24 }],
  }));
  const summary = { ...base, nickname: 'Twelve_chars', level: 10, eloChange: -116, avatar: 'https://example.com/me.png', matches };
  const cards = summaryCards(summary, realIcons).map((c) => c.toJSON());
  assert.equal(cards.length, 2);
  for (const card of cards) {
    assert.ok(read(card).parts <= 40);
    const length = [...JSON.stringify(card).matchAll(/"content":("(?:[^"\\]|\\.)*")/g)]
      .reduce((total, [, text]) => total + JSON.parse(text ?? '""').length, 0);
    assert.ok(length > 3000 && length <= 4000, `${length} characters`);
  }
});

test('dates show one day once, and years only when they differ', () => {
  const dates = (from: Date, to: Date) =>
    render({ ...base, from: from.getTime(), to: to.getTime() }).texts[0]?.split('\n')[2];
  assert.equal(dates(new Date(2026, 11, 4, 1), new Date(2026, 11, 4, 2)), '**Last 7 days** · 4 Dec');
  assert.equal(dates(new Date(2026, 11, 20), new Date(2027, 0, 3)), '**Last 7 days** · 20 Dec 2026 - 3 Jan 2027');
});

test('the flag and region are left out when unknown', () => {
  const details = (change: Partial<Summary>) => render({ ...base, ...change }).texts[0]?.split('\n')[1];
  assert.equal(details({ country: undefined }), 'EU <:level_4:1> **1043**');
  assert.equal(details({ country: '', region: undefined }), '<:level_4:1> **1043**');
});

test('Elo changes of any length', () => {
  const names = ['minus_5', 'minus_1', 'minus_last_6', 'minus_end_16', 'minus_end_00', 'plus_1', 'plus_last_0'];
  const eloIcons = new Map(names.map((name) => [name, `<${name}>`]));
  const line = (eloChange: number) =>
    JSON.stringify(summaryCards({ ...base, eloChange }, eloIcons)).match(/## ([^"\\]*)/)?.[1];
  assert.equal(line(-5), '<minus_5>');
  assert.equal(line(-16), '<minus_1><minus_last_6>');
  assert.equal(line(-116), '<minus_1><minus_end_16>');
  assert.equal(line(-100), '<minus_1><minus_end_00>');
  assert.equal(line(10), '<plus_1><plus_last_0>');
  assert.equal(line(0), '0');
  assert.equal(line(-1016), '-1016');
});

test('spaces in match links are ones Discord keeps', () => {
  const links = JSON.stringify(summaryCards(base, icons)).match(/\[`[^`]*`\]/g) ?? [];
  assert.equal(links.length, 3);
  for (const link of links) assert.doesNotMatch(link, /(?! )\p{Zs}/u);
});

test('no matches', () => {
  const { texts, pictures } = render({ ...base, matches: [], eloChange: 0, estimated: false });
  assert.equal(texts[1], '### No matches');
  assert.equal(texts.length, 2);
  assert.deepEqual(pictures, []);
});
