'use client';

import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { apiClient } from '@/lib/api/client';
import { unwrapApiData } from '@/lib/utils';
import { useCommissionAccrual } from '@/hooks/use-commission-accrual';
import { commissionPopupForNow, type CommissionNoticeStage, type CommissionUiBill } from '@/lib/commission-ui';
import type { CommissionBillsData } from '@/types/api';

interface Notice {
  stage: CommissionNoticeStage;
  sessionKey: string;
  message: string;
}

export function CommissionNoticePopup() {
  const { data: accrued } = useCommissionAccrual();
  const { data: billsData } = useQuery<CommissionBillsData>({
    queryKey: ['commission-bills'],
    queryFn: async () => {
      const { data } = await apiClient.get('/commission/my-bills');
      return unwrapApiData<CommissionBillsData>(data);
    },
    staleTime: 0,
    refetchInterval: 15_000,
  });
  const bills = (billsData?.bills ?? []) as CommissionUiBill[];
  const notice = useMemo(() => {
    if (!accrued) return null;
    return commissionPopupForNow(new Date(), accrued, bills);
  }, [accrued, bills]);
  const [visible, setVisible] = useState<Notice | null>(null);

  useEffect(() => {
    setVisible((current) => {
      if (!notice) return null;
      if (current?.sessionKey === notice.sessionKey) return current;
      if (sessionStorage.getItem(notice.sessionKey)) return null;
      sessionStorage.setItem(notice.sessionKey, 'shown');
      return notice;
    });
  }, [notice]);

  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Commission billing reminder">
      <div className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl">
        <button type="button" onClick={() => setVisible(null)} aria-label="Dismiss commission reminder" className="absolute right-3 top-3 rounded-full p-2 text-gray-500 hover:bg-gray-100">
          <X className="h-4 w-4" />
        </button>
        <h2 className="pr-8 text-base font-bold text-gray-900">{visible.stage === 'prebill' ? 'Weekly bill reminder' : visible.stage === 'bill-ready' ? 'Commission bill ready' : 'Commission bill overdue'}</h2>
        <p className="mt-3 text-sm leading-6 text-gray-600">{visible.message}</p>
        {visible.stage !== 'prebill' && <a href="/dashboard/commission" className="mt-4 inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white">View commission bill</a>}
      </div>
    </div>
  );
}
