import { readdir } from 'node:fs/promises';
import { join, parse } from 'node:path';
import type { ClientApplication } from 'discord.js';

/**
 * Emoji text by picture name: maps such as `de_nuke`, the `win` and `loss` badges, colored round counts such as
 * `win_13` and `loss_8`, FACEIT levels such as `level_4`, parts of Elo changes such as `minus_8`, `minus_last_7` and
 * `minus_end_16`, and `blank`, an invisible spacer.
 */
export type Icons = ReadonlyMap<string, string>;

const ASSETS = join(import.meta.dirname, '..', 'assets');

/** Uploads pictures the bot's application does not have as emojis yet, and returns them all. */
export async function loadIcons(application: ClientApplication): Promise<Icons> {
  const emojis = await application.emojis.fetch();
  const icons = new Map<string, string>();
  for (const folder of ['maps', 'score', 'levels', 'elo']) {
    for (const file of await readdir(join(ASSETS, folder))) {
      const { name, ext } = parse(file);
      if (ext !== '.png') continue;
      const emoji =
        emojis.find((e) => e.name === name) ??
        (await application.emojis.create({ attachment: join(ASSETS, folder, file), name }));
      // Discord finds emojis by ID. Leaving out the name saves characters, which are limited per message.
      icons.set(name, `<:_:${emoji.id}>`);
    }
  }
  return icons;
}
