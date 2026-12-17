'use client';

import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Props = {
  onEnterOtp: () => void;
  className?: string;
};

/**
 * Legacy component; waiting orders use the seller Accept/Reject controls.
 */
export function SellerPendingOtpCallout({ onEnterOtp, className }: Props) {
  return (
    <div
      className={`rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2.5 ${className ?? ''}`}
    >
      <div className="flex items-start gap-2">
        <KeyRound className="h-4 w-4 text-amber-700 flex-shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-semibold text-amber-900 leading-snug">
            Waiting for the seller to respond
          </p>
          <p className="text-[11px] text-amber-800/90 leading-relaxed">
            Accept or reject the order in the seller dashboard. No customer confirmation code is required.
          </p>
        </div>
      </div>
      <Button
        onClick={onEnterOtp}
        className="w-full h-11 rounded-xl font-bold text-sm bg-amber-500 hover:bg-amber-600 text-white border-0"
      >
        Review order
      </Button>
    </div>
  );
}
