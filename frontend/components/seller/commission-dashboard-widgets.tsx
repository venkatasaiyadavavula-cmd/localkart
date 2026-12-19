'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarClock, IndianRupee } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData, formatPrice } from '@/lib/utils';
import { formatCalendarDateWeekday } from '@/lib/utils/date';
import { useCommissionAccrual } from '@/hooks/use-commission-accrual';
import { accruedCommissionCardText, outstandingCommissionBanner, type CommissionUiBill } from '@/lib/commission-ui';
import { CommissionNoticePopup } from './commission-notice-popup';
import { preSuspensionWarningKey } from '@/lib/suspension-ui';
import type { CommissionBillsData } from '@/types/api';

export function CommissionDashboardWidgets() {
  const { data: accrued } = useCommissionAccrual();
  const { data: billsData } = useQuery<CommissionBillsData>({
    queryKey: ['commission-bills'],
    queryFn: async () => {
      const { data } = await apiClient.get('/commission/my-bills');
      return unwrapApiData<CommissionBillsData>(data);
    },
    staleTime: 0,
    refetchInterval: 10_000,
  });
  const banner = outstandingCommissionBanner((billsData?.bills ?? []) as CommissionUiBill[]);
  const { data: suspensionStatus } = useQuery<{ enabled: boolean; willSuspendInDays: number | null }>({
    queryKey: ['commission-suspension-status'],
    queryFn: async () => { const { data } = await apiClient.get('/commission/my-suspension-status'); return unwrapApiData(data); },
    refetchInterval: 15_000,
  });
  const [warningOpen, setWarningOpen] = useState(false);
  useEffect(() => {
    const days = suspensionStatus?.willSuspendInDays;
    if (!suspensionStatus?.enabled || !days || days < 1) { setWarningOpen(false); return; }
    const key = preSuspensionWarningKey(days);
    if (sessionStorage.getItem(key)) { setWarningOpen(false); return; }
    sessionStorage.setItem(key, 'shown');
    setWarningOpen(true);
  }, [suspensionStatus?.enabled, suspensionStatus?.willSuspendInDays]);

  return (
    <>
      <CommissionNoticePopup />
      <div className="space-y-3">
        {suspensionStatus?.enabled && suspensionStatus.willSuspendInDays != null && (
          <section role="status" data-testid="commission-pre-suspension-banner" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-semibold text-red-950">Your shop will be suspended in {suspensionStatus.willSuspendInDays} days if the bill is not paid</p>
            <Link href="/dashboard/commission" className="rounded-xl bg-red-800 px-4 py-2 text-sm font-bold text-white">Pay now</Link>
          </section>
        )}
        {warningOpen && suspensionStatus?.willSuspendInDays != null && (
          <div role="dialog" aria-modal="true" aria-label="Shop suspension warning" className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"><p className="font-bold">Commission bill payment reminder</p><p className="mt-3 text-sm">Your shop will be suspended in {suspensionStatus.willSuspendInDays} days if the bill is not paid</p><div className="mt-4 flex gap-2"><Link href="/dashboard/commission" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">Pay now</Link><button onClick={() => setWarningOpen(false)} className="rounded-lg border px-4 py-2 text-sm">Dismiss</button></div></div>
          </div>
        )}
        {banner && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4" role="status" data-testid="commission-unpaid-banner">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <p className="text-sm font-bold text-amber-950">Commission bill needs payment</p>
                  <p className="text-sm text-amber-900">Amount: {formatPrice(banner.amount)} · Due {formatCalendarDateWeekday(banner.dueDate)} · Fine so far: {formatPrice(banner.fineAmount)}</p>
                </div>
              </div>
              <Link href="/dashboard/commission" className="inline-flex items-center gap-1 rounded-xl bg-amber-800 px-4 py-2 text-sm font-bold text-white hover:bg-amber-900">Pay now <ArrowRight className="h-4 w-4" /></Link>
            </div>
          </section>
        )}
        {accrued && (
          <Link href="/dashboard/commission" className="block rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm hover:border-indigo-300" data-testid="commission-accrual-card">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><IndianRupee className="h-5 w-5" /></span>
                <div>
                  <p className="text-sm font-bold text-gray-900">{accruedCommissionCardText(accrued)}</p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-gray-500"><CalendarClock className="h-3.5 w-3.5" />Next bill generation: Friday 12:00 AM IST · {formatCalendarDateWeekday(accrued.nextBillDate)}</p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-gray-400" />
            </div>
          </Link>
        )}
      </div>
    </>
  );
}
