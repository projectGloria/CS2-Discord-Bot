import { Faceit, FaceitError } from '../src/faceit.ts';
import { PERIODS, summarize, type PeriodName, type Summary } from '../src/summary.ts';
import { BrowserStore } from './browser-store.ts';
import { h } from './dom.ts';
import { MatchPopup } from './match-popup.ts';
import { MAP_ICONS, mapIcon, summaryView } from './view.ts';

const SITE_NAME = document.title;
/** Unlike the bot's 24 hours, this has something to show for nearly everyone. */
const DEFAULT_PERIOD: PeriodName = 'matches30';
const MAX_RECENT = 8;
const MAX_SIMILAR = 6;

/** The build fills these in. */
const setting = (name: string) => document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content ?? '';

function browserStorage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

const faceit = new Faceit(setting('faceit-key'), undefined, setting('faceit-url'));
const store = new BrowserStore(browserStorage());
const matchPopup = new MatchPopup(faceit);
const form = document.querySelector('form')!;
const input = form.querySelector('input')!;
const recent = document.querySelector<HTMLElement>('#recent')!;
const status = document.querySelector<HTMLElement>('#status')!;
const result = document.querySelector<HTMLElement>('#result')!;
/** Counts lookups, so a slow answer cannot replace a newer one. */
let latest = 0;
let shownPlayer: string | undefined;
let shownPlayerId = '';

function address(player: string, period: PeriodName): string {
  const query = new URLSearchParams({ player });
  if (period !== DEFAULT_PERIOD) query.set('period', period);
  return `?${query}`;
}

function readAddress(): { player: string; period: PeriodName } {
  const query = new URLSearchParams(location.search);
  const period = query.get('period') ?? '';
  return {
    player: query.get('player')?.trim() ?? '',
    period: Object.hasOwn(PERIODS, period) ? (period as PeriodName) : DEFAULT_PERIOD,
  };
}

const playerLink = (name: string) => h('a', { class: 'player', href: address(name, DEFAULT_PERIOD) }, name);

function periodLinks(player: string, selected: PeriodName): HTMLElement {
  const links = Object.entries(PERIODS).map(([name, { label }]) =>
    h(
      'a',
      {
        href: address(player, name as PeriodName),
        'data-period': name,
        'aria-current': name === selected ? 'true' : undefined,
      },
      label.replace(/^last /, ''),
    ),
  );
  return h('nav', { class: 'periods', 'aria-label': 'Show the last' }, ...links);
}

function recentPlayer(name: string): HTMLElement {
  const remove = h('button', { type: 'button', 'aria-label': `Remove ${name}`, title: 'Remove' }, '×');
  remove.addEventListener('click', () => {
    const index = store.recent().indexOf(name);
    store.removeRecent(name);
    showRecent();
    // Keeps the keyboard's place in the list.
    const buttons = recent.querySelectorAll('button');
    (buttons[Math.min(index, buttons.length - 1)] ?? input).focus();
  });
  return h('span', { class: 'recent-player' }, playerLink(name), remove);
}

function showRecent(): void {
  const names = store.recent().slice(0, MAX_RECENT);
  recent.hidden = names.length === 0;
  recent.replaceChildren('Recent', ...names.map(recentPlayer));
}

/** FACEIT wants the exact capital letters, so when a name is not found this looks for other spellings. */
async function lookUp(nickname: string, period: PeriodName): Promise<Summary | { similar: string[] }> {
  try {
    return await summarize(faceit, store, nickname, '', period);
  } catch (error) {
    if (!(error instanceof FaceitError) || error.kind !== 'not-found') throw error;
  }
  const names = await faceit.searchNicknames(nickname);
  const same = names.filter((name) => name.toLowerCase() === nickname.toLowerCase());
  const [only] = same;
  if (only !== undefined && same.length === 1 && only !== nickname) {
    return summarize(faceit, store, only, '', period);
  }
  return { similar: (same.length > 0 ? same : names).slice(0, MAX_SIMILAR) };
}

function errorMessage(error: unknown, nickname: string): string {
  switch (error instanceof FaceitError ? error.kind : undefined) {
    case 'not-found':
      return `No FACEIT player is named ${nickname}. Check the spelling.`;
    case 'no-cs2':
      return `${nickname} has no CS2 Elo on FACEIT.`;
    case 'rate-limited':
      return 'FACEIT is getting too many requests from this page. Try again in a few minutes.';
    case 'unauthorized':
      return "FACEIT rejected this page's API key. The site owner needs to check it.";
    case 'unavailable':
      return 'FACEIT is not responding. Check your connection, or try again later.';
    default:
      return 'Something went wrong. Reload the page and try again.';
  }
}

function showSummary(summary: Summary, period: PeriodName): void {
  shownPlayer = summary.nickname;
  shownPlayerId = summary.playerId;
  input.value = summary.nickname;
  document.title = `${summary.nickname} · ${SITE_NAME}`;
  history.replaceState(null, '', address(summary.nickname, period));
  const hadFocus = document.activeElement?.closest('.periods') != null;
  result.replaceChildren(...summaryView(summary, periodLinks(summary.nickname, period)));
  if (hadFocus) result.querySelector<HTMLElement>('[aria-current]')?.focus();
}

function showProblem(message: string, similar: string[] = []): void {
  shownPlayer = undefined;
  document.title = SITE_NAME;
  result.replaceChildren();
  status.replaceChildren(h('p', {}, message));
  if (similar.length > 0) status.append(h('p', { class: 'players' }, 'Similar names', ...similar.map(playerLink)));
}

/** Shows whatever the address asks for. */
/** The map icons, one after another. On the page from the start, so they are there for the first search. */
const loading = h('div', { id: 'loading', 'aria-hidden': 'true', hidden: '' }, ...[...MAP_ICONS].map(mapIcon));
[...loading.children].forEach((icon, index) => (icon as HTMLElement).style.setProperty('--index', String(index)));
status.before(loading);

async function show(): Promise<void> {
  const { player, period } = readAddress();
  const lookup = ++latest;
  matchPopup.close();
  document.body.classList.toggle('home', player === '');
  input.value = player;
  status.replaceChildren();
  loading.hidden = true;
  // Keep the old numbers, dimmed, while only the period changes.
  if (player === '' || player !== shownPlayer) {
    shownPlayer = undefined;
    result.replaceChildren();
  }
  showRecent();
  if (player === '') {
    document.title = SITE_NAME;
    result.removeAttribute('aria-busy');
    input.focus();
    return;
  }
  for (const link of result.querySelectorAll<HTMLElement>('[data-period]')) {
    if (link.dataset['period'] === period) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  result.setAttribute('aria-busy', 'true');
  status.textContent = `Looking up ${player}…`;
  loading.hidden = shownPlayer !== undefined;
  try {
    const found = await lookUp(player, period);
    if (lookup !== latest) return;
    loading.hidden = true;
    if ('similar' in found) {
      showProblem(errorMessage(new FaceitError('not-found', ''), player), found.similar);
    } else {
      status.replaceChildren();
      showSummary(found, period);
    }
  } catch (error) {
    if (lookup !== latest) return;
    loading.hidden = true;
    console.error(`Looking up ${player} failed:`, error);
    showProblem(errorMessage(error, player));
  }
  result.removeAttribute('aria-busy');
  showRecent();
}

function go(url: string): void {
  history.pushState(null, '', url);
  void show();
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const player = input.value.trim();
  if (player === '') return;
  input.blur();
  go(address(player, readAddress().period));
});

// Matches open over the page. Links to other players and periods work without loading it again.
document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  const matchId = link?.dataset['match'];
  if (matchId !== undefined) {
    event.preventDefault();
    void matchPopup.open(matchId, shownPlayerId);
    return;
  }
  if (!link || link.target || link.origin !== location.origin || link.pathname !== location.pathname) return;
  event.preventDefault();
  go(link.href);
});

addEventListener('popstate', () => void show());
void show();
