import {
  escapeMarkdown,
  MessageFlags,
  SlashCommandBuilder,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { summaryCards } from './card.ts';
import { FaceitError, type Faceit } from './faceit.ts';
import type { Icons } from './icons.ts';
import type { Store } from './store.ts';
import { PERIODS, summarize, type PeriodName, type Summary } from './summary.ts';

export const command = new SlashCommandBuilder()
  .setName('faceit')
  .setDescription("Summarize a player's recent CS2 matches")
  .addStringOption((option) =>
    option
      .setName('player')
      .setDescription('FACEIT nickname')
      .setRequired(true)
      .setMaxLength(50)
      .setAutocomplete(true),
  )
  .addStringOption((option) =>
    option
      .setName('period')
      .setDescription('Defaults to the last 24 hours')
      .addChoices(Object.entries(PERIODS).map(([value, { label }]) => ({ name: label, value }))),
  );

export async function autocomplete(interaction: AutocompleteInteraction, store: Store): Promise<void> {
  const names = store.suggest(interaction.user.id, interaction.options.getFocused().trim());
  await interaction.respond(names.map((name) => ({ name, value: name })));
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

export async function execute(
  interaction: ChatInputCommandInteraction,
  faceit: Faceit,
  store: Store,
  icons: Promise<Icons>,
): Promise<void> {
  const nickname = interaction.options.getString('player', true).trim();
  // Discord only accepts the choices listed above.
  const period = (interaction.options.getString('period') ?? 'today') as PeriodName;
  await interaction.deferReply();
  let summary: Summary;
  try {
    summary = await summarize(faceit, store, nickname, interaction.user.id, period);
  } catch (error) {
    console.error(`/faceit ${nickname} failed:`, error);
    // The deferred reply is public, so replace it with a message only the user sees.
    await interaction.deleteReply();
    await interaction.followUp({ content: errorMessage(error, nickname), flags: MessageFlags.Ephemeral });
    return;
  }
  const [card, ...more] = summaryCards(summary, await icons).map((c) => ({
    components: [c],
    flags: MessageFlags.IsComponentsV2 as const,
  }));
  if (card) await interaction.editReply(card);
  for (const next of more) await interaction.followUp(next);
}
