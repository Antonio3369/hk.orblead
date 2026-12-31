/** Calendar month helpers; txn_time comparisons assume ISO-like YYYY-MM-DD… strings. */

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatLocalYmd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function dayAfterYmd(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const next = new Date(y, m - 1, d + 1);
  return formatLocalYmd(next);
}

/** Half-open [start, endExclusive) for a calendar month YYYY-MM. */
export function monthYmToHalfOpenRange(ym: string): { start: string; endExclusive: string } {
  const [y, m] = ym.split("-").map(Number);
  const start = `${y}-${pad2(m)}-01`;
  const endExclusive = m === 12 ? `${y + 1}-01-01` : `${y}-${pad2(m + 1)}-01`;
  return { start, endExclusive };
}

/** Inclusive end YMD for a calendar month. */
export function lastDayOfMonthYm(ym: string): string {
  const { endExclusive } = monthYmToHalfOpenRange(ym);
  const d = new Date(
    Number(endExclusive.slice(0, 4)),
    Number(endExclusive.slice(5, 7)) - 1,
    0
  );
  return formatLocalYmd(d);
}

export function addMonthsToYm(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export function currentMonthYm(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

/** Latest complete calendar month (same as legacy「上月」). */
export function defaultListMonthYm(): string {
  return addMonthsToYm(currentMonthYm(), -1);
}

/** 商戶列表頁初次打開：當前自然月（本月 1 日至昨日口徑由 listMerchantsForUser 處理）。 */
export function defaultMerchantsListMonthYm(): string {
  return currentMonthYm();
}

export function monthYmToLabel(ym: string): string {
  const [, m] = ym.split("-").map(Number);
  return `${m}月`;
}

export function monthYmToSelectLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  const curY = new Date().getFullYear();
  return y === curY ? `${y} 年 ${m} 月` : `${y} 年 ${m} 月`;
}

export function parseMonthYmParam(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  const s = String(raw).trim();
  if (!/^\d{4}-\d{2}$/.test(s)) return null;
  const month = Number(s.slice(5, 7));
  if (month < 1 || month > 12) return null;
  return s;
}

export function getMtdThroughYesterdayRange(): { start: string; end: string; days: number } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  if (yesterday < monthStart) {
    return { start: formatLocalYmd(monthStart), end: formatLocalYmd(monthStart), days: 0 };
  }

  return {
    start: formatLocalYmd(monthStart),
    end: formatLocalYmd(yesterday),
    days: yesterday.getDate(),
  };
}

export function inclusiveRangeToHalfOpen(startInclusive: string, endInclusive: string): {
  start: string;
  endExclusive: string;
} {
  return { start: startInclusive, endExclusive: dayAfterYmd(endInclusive) };
}

export function earliestTransactionMonthYm(db: { prepare: (sql: string) => { get: () => unknown } }): string | null {
  const row = db.prepare(`SELECT MIN(substr(txn_time, 1, 7)) as ym FROM transactions`).get() as {
    ym: string | null;
  };
  return row.ym && /^\d{4}-\d{2}$/.test(row.ym) ? row.ym : null;
}

/** 商戶列表月份下拉（僅 GET /merchants 使用）；始終包含當月以便預設與可選一致。 */
export function listSelectableMonthYms(db: { prepare: (sql: string) => { get: () => unknown } }): string[] {
  const current = currentMonthYm();
  const earliest = earliestTransactionMonthYm(db);
  if (!earliest) return [current];
  const months: string[] = [];
  let cursor = earliest;
  const end = current;
  while (cursor <= end) {
    months.push(cursor);
    cursor = addMonthsToYm(cursor, 1);
  }
  if (!months.includes(current)) months.push(current);
  return months;
}

export function isYmCurrentMonth(ym: string): boolean {
  return ym === currentMonthYm();
}

/** Amount range for list view: full month or MTD through yesterday when ym is current month. */
export function viewMonthAmountRange(ym: string): { start: string; endExclusive: string; throughYesterday: boolean } {
  if (isYmCurrentMonth(ym)) {
    const mtd = getMtdThroughYesterdayRange();
    const { endExclusive } = inclusiveRangeToHalfOpen(mtd.start, mtd.end);
    return { start: mtd.start, endExclusive, throughYesterday: true };
  }
  return { ...monthYmToHalfOpenRange(ym), throughYesterday: false };
}