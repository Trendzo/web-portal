/** Return periods as the API takes them, on the Indian calendar. */
const istNow = () => new Date(Date.now() + 5.5 * 3_600_000);

/**
 * The last eight quarters, newest first, as `YYYY-Qn` (YYYY = the financial year's first year). Completed
 * quarters only, unless `includeCurrent`.
 */
export function recentQuarters(includeCurrent = false): { value: string; label: string }[] {
  const ist = istNow();
  // Months since April 2000, so quarter arithmetic ignores year ends.
  const index = (ist.getUTCFullYear() - 2000) * 12 + ist.getUTCMonth() - 3;
  const current = Math.floor(index / 3);
  const names = ['Apr–Jun', 'Jul–Sep', 'Oct–Dec', 'Jan–Mar'];
  return Array.from({ length: 8 }, (_, i) => {
    const q = current - i - (includeCurrent ? 0 : 1);
    const fy = 2000 + Math.floor(q / 4);
    const n = ((q % 4) + 4) % 4;
    return { value: `${fy}-Q${n + 1}`, label: `${names[n]} · FY ${fy}-${String((fy + 1) % 100).padStart(2, '0')}` };
  });
}
