export type CommissionNoticeStage = 'prebill' | 'bill-ready' | 'overdue';

export interface CommissionUiBill {
  id: string;
  billDate: string;
  status: 'pending' | 'paid' | 'overdue';
  commissionAmount: number;
  fineAmount?: number;
  videoUploadFees?: number;
  adCampaignFees?: number;
  daysOverdue?: number;
  totalDue?: number;
}

export interface AccruedCommissionSummary {
  orderCount: number;
  commissionAmount: number;
}

function istParts(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${value('year')}-${value('month')}-${value('day')}`,
    weekday: value('weekday'),
    hour: Number(value('hour')),
    minute: Number(value('minute')),
  };
}

export function formatRs(amount: number) {
  const rounded = Number(amount || 0);
  return Number.isInteger(rounded)
    ? rounded.toLocaleString('en-IN')
    : rounded.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function accruedCommissionCardText(summary: AccruedCommissionSummary) {
  return `Pending commission (not billed yet): Rs ${formatRs(summary.commissionAmount)} from ${summary.orderCount} delivered orders`;
}

export function outstandingCommissionBanner(bills: CommissionUiBill[]) {
  const unpaid = bills.filter((bill) => bill.status !== 'paid');
  if (!unpaid.length) return null;
  unpaid.sort((a, b) => a.billDate.localeCompare(b.billDate));
  const bill = unpaid.find((row) => row.status === 'overdue') ?? unpaid[0];
  const totalDue = (row: CommissionUiBill) => row.totalDue ?? Number(row.commissionAmount || 0)
    + Number(row.fineAmount || 0) + Number(row.videoUploadFees || 0) + Number(row.adCampaignFees || 0);
  return {
    bill,
    amount: unpaid.reduce((sum, row) => sum + totalDue(row), 0),
    dueDate: bill.billDate,
    fineAmount: unpaid.reduce((sum, row) => sum + Number(row.fineAmount || 0), 0),
  };
}

function calendarDaysLate(billDate: string, today: string) {
  const due = new Date(`${billDate}T00:00:00Z`).getTime();
  const current = new Date(`${today}T00:00:00Z`).getTime();
  return Math.max(0, Math.floor((current - due) / 86_400_000));
}

export function commissionPopupForNow(
  now: Date,
  accrued: AccruedCommissionSummary,
  bills: CommissionUiBill[],
): { stage: CommissionNoticeStage; sessionKey: string; message: string } | null {
  const { date, weekday, hour, minute } = istParts(now);
  const overdue = bills
    .filter((bill) => bill.status === 'overdue' || (bill.status === 'pending' && bill.billDate < date))
    .sort((a, b) => a.billDate.localeCompare(b.billDate))[0];
  if (overdue) {
    const days = Math.max(Number(overdue.daysOverdue || 0), calendarDaysLate(overdue.billDate, date));
    const fine = Number(overdue.fineAmount || 0);
    return {
      stage: 'overdue',
      sessionKey: `commission-notice:overdue:${overdue.id}`,
      message: `Your bill is ${days} day${days === 1 ? '' : 's'} overdue. Fine so far: Rs ${formatRs(fine)}.`,
    };
  }

  const billReady = bills.find((bill) => bill.status === 'pending' && bill.billDate === date);
  if (billReady) {
    return {
      stage: 'bill-ready',
      sessionKey: `commission-notice:bill-ready:${billReady.id}`,
      message: 'Pay before midnight tonight to avoid the Rs 25/day fine.',
    };
  }

  const beforeBill = weekday === 'Thu' || (weekday === 'Fri' && hour === 0 && minute < 5);
  if (beforeBill && accrued.commissionAmount > 0) {
    const upcomingFriday = weekday === 'Thu'
      ? new Date(new Date(`${date}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10)
      : date;
    const weekKey = upcomingFriday;
    return {
      stage: 'prebill',
      sessionKey: `commission-notice:prebill:${weekKey}`,
      message: `Your weekly bill is generated at 12 AM Friday. Pending so far: Rs ${formatRs(accrued.commissionAmount)}.`,
    };
  }
  return null;
}

export function whatsappReminderUrl(row: {
  sellerName: string;
  sellerPhone: string;
  shopName: string;
  weekLabel: string;
  amount: number;
  fineAmount: number;
}) {
  let phone = row.sellerPhone.replace(/\D/g, '');
  if (phone.length === 10) phone = `91${phone}`;
  const message = `Hello ${row.sellerName || 'Seller'}, your LocalKart commission bill for ${row.shopName} (${row.weekLabel}) is Rs ${formatRs(row.amount)}. Fine so far: Rs ${formatRs(row.fineAmount)}. Please pay from your seller dashboard.`;
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
