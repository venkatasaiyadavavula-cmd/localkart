export function daysUntilCommissionSuspension(billDate: string, now: Date): number | null {
  const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = (type: string) => todayParts.find((part) => part.type === type)?.value ?? '';
  const today = `${value('year')}-${value('month')}-${value('day')}`;
  const due = Date.parse(`${billDate}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  const daysLate = Math.max(0, Math.floor((current - due) / 86_400_000));
  return daysLate >= 1 && daysLate <= 4 ? 5 - daysLate : null;
}

export function preSuspensionWarningKey(days: number) {
  return `commission-suspension-warning:${days}`;
}
