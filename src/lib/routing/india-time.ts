const IST_OFFSET_MS = 330 * 60_000;

export function indiaDate(date = new Date(), daysFromNow = 0): string {
  return new Date(date.getTime() + IST_OFFSET_MS + daysFromNow * 86_400_000).toISOString().slice(0, 10);
}

export function indiaTimeMs(date: string, time: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) return NaN;
  return Date.parse(`${date}T${time}:00+05:30`);
}

export function arrivesBy(arrival: string, date: string, time: string): boolean {
  const arrive = Date.parse(arrival);
  const deadline = indiaTimeMs(date, time);
  return Number.isFinite(arrive) && Number.isFinite(deadline) && arrive <= deadline;
}
