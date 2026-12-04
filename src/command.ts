import { summaryCards, type Icons } from './card.ts';
import { COMPONENTS_V2, EPHEMERAL, escapeMarkdown, type Interaction, type Reply } from './discord.ts';
import { FaceitError, type Faceit } from './faceit.ts';
import type { Store } from './store.ts';
import { PERIODS, summarize, type PeriodName, type Summary } from './summary.ts';

/** What `npm run setup` tells Discord about the command. Option type 3 is text. */
export const command = {
  name: 'faceit',
  description: "Summarize a player's recent CS2 matches",
  // Only in servers that added the bot, not in direct messages.
  integration_types: [0],
  contexts: [0],
  options: [
    {
      type: 3,
      name: 'player',
      description: 'FACEIT nickname',
      required: true,
      max_length: 50,
      autocomplete: true,
    },
    {
      type: 3,
      name: 'period',
      description: 'Which matches to cover',
      required: true,
      choices: Object.entries(PERIODS).map(([value, { label }]) => ({ name: label, value })),
    },
  ],
};

const option = (interaction: Interaction, name: string) =>
  interaction.data?.options?.find((o) => o.name === name)?.value;
const userId = (interaction: Interaction) => (interaction.member?.user ?? interaction.user)?.id ?? '';

export async function suggestions(interaction: Interaction, store: Store): Promise<{ name: string; value: string }[]> {
  const names = await store.suggest(userId(interaction), (option(interaction, 'player') ?? '').trim());
  return names.map((name) => ({ name, value: name }));
}

function errorMessage(error: unknown, nickname: string): string {
  const name = escapeMarkdown(nickname);
  switch (error instanceof FaceitError ? error.kind : undefined) {
    case 'not-found':
      return `No FACEIT player named **${name}**. Check the spelling, including capital letters.`;
    case 'no-cs2':
      return `**${name}** has no CS2 Elo on FACEIT.`;
    case 'rate-limited':
      return 'FACEIT is getting too many requests from the bot. Try again in a few minutes.';
    case 'unauthorized':
      return "FACEIT rejected the bot's API key. The bot owner needs to check it.";
    case 'unavailable':
      return 'FACEIT is not responding right now. Try again later.';
    default:
      return 'Something went wrong. Details are in the bot log.';
  }
}

/** Answers /faceit, after Discord was told that the answer comes later. */
export async function execute(
  interaction: Interaction,
  reply: Reply,
  faceit: Faceit,
  store: Store,
  icons: Icons,
): Promise<void> {
  const nickname = (option(interaction, 'player') ?? '').trim();
  // Discord only accepts the choices listed above.
  const period = (option(interaction, 'period') ?? 'today') as PeriodName;
  let summary: Summary;
  try {
    summary = await summarize(faceit, store, nickname, userId(interaction), period);
  } catch (error) {
    console.error(`/faceit ${nickname} failed:`, error);
    // The message that says the bot is thinking is public, so replace it with one only the user sees.
    await reply.delete();
    await reply.followUp({ content: errorMessage(error, nickname), flags: EPHEMERAL });
    return;
  }
  const [card, ...more] = summaryCards(summary, icons).map((c) => ({ components: [c], flags: COMPONENTS_V2 }));
  if (card) await reply.edit(card);
  for (const next of more) await reply.followUp(next);
}
