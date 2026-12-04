import { FaceitError, type Faceit, type MatchDetails, type MatchMap, type MatchTeam, type Scorer } from '../src/faceit.ts';
import { headshots, killsPerDeath, mapName } from '../src/format.ts';
import { h } from './dom.ts';
import { FRIENDS } from './friends.ts';
import { killLine, levelIcon, mapIcon, matchUrl, newTab, playerUrl, table, type Column } from './view.ts';

const MINUTE = 60_000;

const explained = (name: string, meaning: string) => h('abbr', { title: meaning }, name);

/** The first letter stands in for a missing picture. FACEIT also links to some that are gone. */
function face({ nickname, avatar }: Scorer): HTMLElement {
  const letter = h('span', { class: 'face' }, nickname.charAt(0).toUpperCase());
  if (!avatar) return letter;
  const picture = h('img', { class: 'face', src: avatar, alt: '', referrerpolicy: 'no-referrer' });
  picture.addEventListener('error', () => picture.replaceWith(letter));
  return picture;
}

function playerCell(player: Scorer, isShown: boolean): HTMLElement {
  const kind = isShown ? 'shown' : FRIENDS.includes(player.id) ? 'friend' : '';
  return h(
    'a',
    { class: `scorer ${kind}`, href: playerUrl(player.nickname), title: `Look up ${player.nickname}` },
    face(player),
    levelIcon(player.level, 22),
    h('span', { class: 'nickname' }, player.nickname),
  );
}

/** Most kills first. */
function teamTable(team: MatchTeam, playerId: string): HTMLElement {
  const columns: Column[] = [
    ['Player', 'left'],
    [killLine('K', 'D', 'A')],
    ['K/D', 'wide'],
    ['ADR'],
    ['HS', 'wide'],
    [explained('Entries', 'First duels of a round, won / taken'), 'extra'],
    [explained('Clutches', '1v1 and 1v2 situations, won / played'), 'extra'],
    [explained('3K+', 'Rounds with three or more kills'), 'extra'],
    [explained('Flashed', 'Enemies flashed'), 'extra'],
    [explained('Utility', 'Damage done with grenades and fire'), 'extra'],
    [explained('MVP', 'Rounds as the most valuable player'), 'wide'],
  ];
  const rows = team.players
    .toSorted((a, b) => b.kills - a.kills || b.adr - a.adr)
    .map((p) => [
      playerCell(p, p.id === playerId),
      killLine(String(p.kills), String(p.deaths), String(p.assists)),
      killsPerDeath([p]),
      String(Math.round(p.adr)),
      headshots([p]),
      `${p.entriesWon} / ${p.entries}`,
      `${p.clutchesWon} / ${p.clutches}`,
      String(p.multiKills),
      String(p.enemiesFlashed),
      String(p.utilityDamage),
      String(p.mvps),
    ]);
  const title = h(
    'span',
    {},
    team.name.replace(/^team_/, 'Team '),
    team.averageElo !== undefined && h('span', { class: 'average' }, `${team.averageElo} average Elo`),
  );
  return table(title, 'scoreboard', columns, rows);
}

function mapSection({ map, teams }: MatchMap, playerId: string): HTMLElement[] {
  const isOwn = (team: MatchTeam) => team.players.some((p) => p.id === playerId);
  const [own, other] = teams.toSorted((a, b) => Number(isOwn(b)) - Number(isOwn(a)));
  if (!own || !other) return [];
  const parts = [
    `First half ${own.firstHalf}:${other.firstHalf}`,
    `second half ${own.secondHalf}:${other.secondHalf}`,
  ];
  if (own.overtime + other.overtime > 0) parts.push(`overtime ${own.overtime}:${other.overtime}`);
  return [
    h(
      'div',
      { class: `outcome ${own.won ? 'won' : 'lost'}` },
      mapIcon(map),
      h('div', {}, h('h2', {}, mapName(map)), h('p', {}, parts.join(', '))),
      h('p', { class: 'final' }, h('b', {}, own.won ? 'Win' : 'Loss'), ` ${own.score}:${other.score}`),
    ),
    teamTable(own, playerId),
    teamTable(other, playerId),
  ];
}

function matchInfo({ competition, startedAt, finishedAt }: MatchDetails): string {
  const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return [
    competition,
    startedAt !== undefined && when.format(startedAt),
    startedAt !== undefined &&
      finishedAt !== undefined &&
      `${Math.round((finishedAt - startedAt) / MINUTE)} minutes`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Shows one match over the page, with everyone's stats. */
export class MatchPopup {
  readonly #faceit: Faceit;
  readonly #info = h('p', { class: 'info' });
  readonly #link = h('a', { ...newTab }, 'Open on FACEIT');
  readonly #content = h('div', { class: 'content' });
  readonly #dialog: HTMLDialogElement;
  /** Finished matches do not change, so each one is asked for once. */
  readonly #known = new Map<string, MatchDetails>();
  #shown: string | undefined;

  constructor(faceit: Faceit) {
    this.#faceit = faceit;
    const close = h('button', { type: 'button', class: 'close', 'aria-label': 'Close', autofocus: '' }, '×');
    close.addEventListener('click', () => this.close());
    this.#dialog = h(
      'dialog',
      { class: 'match', 'aria-label': 'Match details' },
      h('div', { class: 'match-top' }, this.#info, this.#link, close),
      this.#content,
    );
    // The content covers the whole pop-up, so only clicks next to it reach the dialog itself.
    this.#dialog.addEventListener('click', (event) => {
      if (event.target === this.#dialog) this.close();
    });
    this.#dialog.addEventListener('close', () => (this.#shown = undefined));
    document.body.append(this.#dialog);
  }

  close(): void {
    this.#dialog.close();
  }

  async open(matchId: string, playerId: string): Promise<void> {
    this.#shown = matchId;
    this.#link.href = matchUrl(matchId);
    this.#info.textContent = '';
    this.#content.replaceChildren(h('p', { role: 'status' }, 'Loading the match…'));
    if (!this.#dialog.open) this.#dialog.showModal();
    this.#content.scrollTop = 0;
    try {
      const details = this.#known.get(matchId) ?? (await this.#faceit.matchDetails(matchId));
      this.#known.set(matchId, details);
      if (this.#shown !== matchId) return;
      this.#info.textContent = matchInfo(details);
      this.#content.replaceChildren(...details.maps.flatMap((map) => mapSection(map, playerId)));
    } catch (error) {
      if (this.#shown !== matchId) return;
      const missing = error instanceof FaceitError && error.kind === 'not-found';
      if (!missing) console.error(`Could not get match ${matchId}:`, error);
      const message = missing
        ? 'FACEIT has no stats for this match.'
        : 'Could not load this match. Try again in a moment, or open it on FACEIT.';
      this.#content.replaceChildren(h('p', { role: 'status' }, message));
    }
  }
}
