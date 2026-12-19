'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CalendarClock, IndianRupee } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData, formatPrice } from '@/lib/utils';
import { formatCalendarDateWeekday } from '@/lib/utils/date';
import { useCommissionAccrual } from '@/hooks/use-commission-accrual';
import { accruedCommissionCardText, outstandingCommissionBanner, type CommissionUiBill } from '@/lib/commission-ui';
import { CommissionNoticePopup } from './commission-notice-popup';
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

  return (
    <>
      <CommissionNoticePopup />
      <div className="space-y-3">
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
