const DAY = 86_400_000;
const at = (week: string, slot: number) => new Date(Date.parse(`${week}T00:00:00Z`) + Math.floor(slot / 2) * DAY);
const name = (d: Date) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
const half = (slot: number) => (slot % 2 === 0 ? 'morning' : 'afternoon');

/** When a job is, for a list: "Mon, Dec 21, morning" or "Mon, Dec 21, morning to Tue, Dec 22, afternoon". */
export function whenOf(week: string, start: number, length: number): string {
  const last = start + length - 1;
  const from = name(at(week, start));
  if (length === 1) return `${from}, ${half(start)}`;
  if (start % 2 === 0 && length === 2) return `${from}, all day`;
  return `${from}, ${half(start)} to ${name(at(week, last))}, ${half(last)}`;
}

/** The Monday of the week a moment is in. */
export const thisWeek = (now = new Date()) => new Date(now.getTime() - ((now.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
