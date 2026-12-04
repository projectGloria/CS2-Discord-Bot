// Checks the API key and prints what FACEIT really returns. Usage: npm run check -- Nihil-
import { Faceit } from '../src/faceit.ts';

const key = process.env.FACEIT_API_KEY;
const nickname = process.argv[2];
if (!key || !nickname) {
  console.error('Set FACEIT_API_KEY in .env, then run: npm run check -- <nickname>');
  process.exit(1);
}

const faceit = new Faceit(key);
const player = await faceit.playerByNickname(nickname);
console.log(`${player.nickname}: current Elo ${player.elo}`);

const now = Date.now();
const matches = await faceit.matches(player.id, now - 14 * 24 * 60 * 60 * 1000, now);
console.log(`\n${matches.length} matches in the last 14 days, as the bot reads them:`);
for (const match of matches) {
  console.log(`  ${new Date(match.finishedAt).toLocaleString()}  ${match.won ? 'won' : 'lost'}`);
}

const [stats] = await faceit.rawStats(player.id, 1);
console.log('\nPer-match stats from the latest match (is there an Elo field?):');
console.log(stats);
