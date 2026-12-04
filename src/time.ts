/** Decides when days start, and the dates on the card. Servers do not know where you live. */
export const TIME_ZONE = 'Europe/Istanbul';

const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
});

/** What a clock in the time zone shows, as if it were UTC. */
function clockTime(time: number): number {
  const parts = Object.fromEntries(clock.formatToParts(time).map(({ type, value }) => [type, Number(value)]));
  const { year = 0, month = 1, day, hour, minute, second } = parts;
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** Midnight `days` days ago. Not always a multiple of 24 hours, because some zones change their clocks. */
export function midnight(now: number, days: number): number {
  const today = new Date(clockTime(now));
  const target = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - days);
  const near = target - (clockTime(target) - target);
  return target - (clockTime(near) - near);
}
