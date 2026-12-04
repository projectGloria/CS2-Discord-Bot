/** The lowest CS2 Elo of FACEIT levels 1 to 10. */
const LEVEL_STARTS = [100, 501, 751, 901, 1051, 1201, 1351, 1531, 1751, 2001];

/** How far a player is through their level, or undefined at level 10, which has no end. */
export function levelProgress(elo: number): { next: number; missing: number; share: number } | undefined {
  const index = LEVEL_STARTS.findIndex((start) => start > elo);
  if (index === -1) return undefined;
  const end = LEVEL_STARTS[index] ?? 0;
  const start = LEVEL_STARTS[index - 1] ?? 0;
  return { next: index + 1, missing: end - elo, share: (elo - start) / (end - start) };
}
