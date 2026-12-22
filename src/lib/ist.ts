/**
 * Counter dates are the shop's calendar days in India (IST), whatever the browser's own timezone says: a sale at
 * 00:30 IST belongs to the new day, and `toISOString()` (UTC) would still call it yesterday.
 */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today's date in IST as YYYY-MM-DD. */
export function istToday(now: Date = new Date()): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The IST calendar date (YYYY-MM-DD) of a date the user picked in their local calendar. */
export function istDateOfPick(picked: Date): string {
  const y = picked.getFullYear();
  const m = String(picked.getMonth() + 1).padStart(2, '0');
  const d = String(picked.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** [start, end) of an IST calendar day as ISO instants. */
export function istDayBounds(dateStr: string): { from: string; to: string } {
  const start = new Date(`${dateStr}T00:00:00.000Z`).getTime() - IST_OFFSET_MS;
  return { from: new Date(start).toISOString(), to: new Date(start + 24 * 60 * 60 * 1000).toISOString() };
}
