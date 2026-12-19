export const COMMISSION_TIME_ZONE = 'Asia/Kolkata';
export const WEEKLY_BILL_CRON = '0 0 * * 5';
export const DAILY_COMMISSION_MAINTENANCE_CRON = '5 0 * * *';
export const WEEKLY_EARNINGS_CRON = WEEKLY_BILL_CRON;
export const FINE_PER_DAY = 25;
export const SUSPEND_AFTER_OVERDUE_DAYS = 4;

export function isCommissionAutoSuspendEnabled(): boolean {
  return process.env.COMMISSION_AUTO_SUSPEND_ENABLED?.trim().toLowerCase() === 'true';
}

export const BILLING_WEEK_DAYS = 7;
export const COMMISSION_CUTOVER_LEGACY_BILL_DATE = '2026-12-18';
export const LEGACY_FINE_PER_DAY = 25;

/** Gate for the existing fifth-late-day suspension threshold. */
export function shouldAutoSuspendCommission(daysOverdue: number): boolean {
  return isCommissionAutoSuspendEnabled() && daysOverdue > SUSPEND_AFTER_OVERDUE_DAYS;
}
