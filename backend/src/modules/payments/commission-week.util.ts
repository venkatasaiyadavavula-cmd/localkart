/** IST calendar helpers. Date columns represent the Friday bill/due date. */
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function toIstDateString(date: Date = new Date()): string {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function parseDateOnly(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00+05:30`);
}

export function istDayOfWeek(date: Date = new Date()): number {
  return new Date(date.getTime() + IST_OFFSET_MS).getUTCDay();
}

export function addIstCalendarDays(date: string, days: number): string {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** Friday (bill/due date) for the Sat–Fri legacy window containing date. Kept for old-bill reconciliation. */
export function getWeekEndingFriday(date: Date = new Date()): string {
  const dateString = toIstDateString(date);
  const daysUntilFriday = (5 - istDayOfWeek(date) + 7) % 7;
  return addIstCalendarDays(dateString, daysUntilFriday);
}

/** Legacy Sat–Fri helper retained for previous bill formats and merge tooling. */
export function getWeekStartSaturday(fridayDate: string): string {
  return addIstCalendarDays(fridayDate, -6);
}

/** Legacy Sat–Fri inclusive range. New billing uses getBillingWindowForBillDate. */
export function getWeekOrderRange(fridayDate: string): { start: Date; end: Date } {
  return {
    start: parseDateOnly(getWeekStartSaturday(fridayDate)),
    end: new Date(`${fridayDate}T23:59:59.999+05:30`),
  };
}

/** Current bill: prior Friday 00:00 through Thursday 23:59:59.999 IST. */
export function getBillingWindowForBillDate(billDate: string): { start: Date; end: Date; weekStartDate: string } {
  const weekStartDate = addIstCalendarDays(billDate, -7);
  const thursday = addIstCalendarDays(billDate, -1);
  return {
    weekStartDate,
    start: parseDateOnly(weekStartDate),
    end: new Date(`${thursday}T23:59:59.999+05:30`),
  };
}

/** Most recent Friday date on or before the supplied instant in IST. */
export function getMostRecentFriday(date: Date = new Date()): string {
  const dateString = toIstDateString(date);
  const daysAfterFriday = (istDayOfWeek(date) - 5 + 7) % 7;
  return addIstCalendarDays(dateString, -daysAfterFriday);
}

/** Current accrual window begins on the most recent Friday and closes next Thursday. */
export function getCurrentBillingWindow(date: Date = new Date()) {
  const weekStartDate = getMostRecentFriday(date);
  const billDate = addIstCalendarDays(weekStartDate, 7);
  const range = getBillingWindowForBillDate(billDate);
  return { ...range, billDate };
}

/** A Friday delivery is deliberately assigned to the following Friday's bill. */
export function getBillDateForDeliveredAt(deliveredAt: Date): string {
  return addIstCalendarDays(getMostRecentFriday(deliveredAt), 7);
}

/** 0 on Friday due date; Saturday is late day 1. */
export function daysOverdueFromFridayDue(fridayDate: string, today: Date = new Date()): number {
  const todayIst = toIstDateString(today);
  if (todayIst <= fridayDate) return 0;
  const start = parseDateOnly(fridayDate).getTime();
  const end = parseDateOnly(todayIst).getTime();
  return Math.floor((end - start) / DAY_MS);
}

/** Legacy daily-bill grouping. */
export function fridayForBillDate(billDate: string): string {
  return getWeekEndingFriday(parseDateOnly(billDate));
}

export function formatWeekLabel(weekStartDate: string, billDate: string): string {
  const fmt = (date: string) => parseDateOnly(date).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata',
  });
  // Preserve the historic Sat–Fri label for existing rows; new rows are Fri–Thu.
  const periodEnd = weekStartDate === addIstCalendarDays(billDate, -7)
    ? addIstCalendarDays(billDate, -1)
    : billDate;
  return `${fmt(weekStartDate)} – ${fmt(periodEnd)}`;
}
