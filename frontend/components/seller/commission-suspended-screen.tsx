'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { formatPrice, unwrapApiData } from '@/lib/utils';
import type { CommissionBillsData } from '@/types/api';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { SupportWhatsAppButton } from '@/components/support-whatsapp-button';
import { formatDate } from '@/lib/utils';
import { verifyCommissionPayment } from '@/lib/commission-payment';

type Props = { shopName?: string; onStatusCheck?: () => Promise<boolean> };

export function CommissionSuspendedScreen({ shopName, onStatusCheck }: Props) {
  const client = useQueryClient();
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [busyBillId, setBusyBillId] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const { data, refetch } = useQuery<CommissionBillsData>({
    queryKey: ['commission-bills'],
    queryFn: async () => { const { data } = await apiClient.get('/commission/my-bills?limit=100'); return unwrapApiData<CommissionBillsData>(data); },
    refetchInterval: 5000,
  });
  const unpaid = (data?.bills ?? []).filter((bill) => bill.status !== 'paid' && (bill.status === 'overdue' || bill.daysOverdue > 0));
  const total = unpaid.reduce((sum, bill) => sum + Number(bill.totalDue ?? Number(bill.commissionAmount) + Number(bill.fineAmount) + Number(bill.videoUploadFees || 0) + Number(bill.adCampaignFees || 0)), 0);

  async function checkStatus(successCopy = false) {
    setChecking(true);
    try {
      await Promise.all([refetch(), client.invalidateQueries({ queryKey: ['commission-bills'] })]);
      const reopened = await onStatusCheck?.();
      if (reopened) {
        toast.success('Payment confirmed. Your shop is open again.');
        router.replace('/dashboard?commissionPayment=success');
        router.refresh();
        return true;
      }
      setMessage(successCopy ? 'Payment is confirmed, but some amount is still due. Pay the remaining bill(s), then check your shop status again.' : 'Your shop is still suspended. If you have paid, wait for payment confirmation and check again.');
      return false;
    } catch {
      setMessage('We could not check your shop status right now. Please try again.');
      return false;
    } finally { setChecking(false); }
  }

  async function payBill(billId: string) {
    if (busyBillId) return;
    setBusyBillId(billId);
    setMessage('Opening secure payment…');
    try {
      const { data: response } = await apiClient.post(`/commission/pay/${billId}`, {});
      const order = unwrapApiData<any>(response) ?? response;
      const openCheckout = () => {
        if (!window.Razorpay) { setMessage('Secure payment could not be opened. Please try again.'); setBusyBillId(null); return; }
        const checkout = new window.Razorpay({
          key: order.key || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
          amount: order.amount,
          currency: order.currency || 'INR',
          name: 'LocalKart',
          description: `Commission bill ${billId}`,
          order_id: order.razorpayOrderId,
          handler: async (result: any) => {
            setMessage('Payment submitted. Checking confirmation…');
            try {
              await verifyCommissionPayment(apiClient, billId, result);
              await checkStatus(true);
            } catch {
              setMessage('Payment is pending confirmation. Please use Check status again in a moment. If the payment failed, you can retry Pay now.');
            } finally { setBusyBillId(null); }
          },
          modal: { ondismiss: () => { setMessage('Payment was cancelled. No payment was confirmed. You can try Pay now again.'); setBusyBillId(null); } },
        });
        checkout.on('payment.failed', () => { setMessage('Payment failed. No payment was confirmed. Please try Pay now again.'); setBusyBillId(null); });
        checkout.open();
      };
      if (window.Razorpay) openCheckout();
      else {
        let script = document.querySelector<HTMLScriptElement>('script[data-razorpay-checkout]');
        if (!script) {
          script = document.createElement('script');
          script.dataset.razorpayCheckout = 'true';
          script.src = 'https://checkout.razorpay.com/v1/checkout.js';
          document.body.appendChild(script);
        }
        script.onload = openCheckout;
        script.onerror = () => { setMessage('Secure payment could not be loaded. Please try again.'); setBusyBillId(null); };
      }
    } catch {
      setMessage('We could not start your payment. Please try again.');
      setBusyBillId(null);
    }
  }

  return <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-5 p-5 md:p-10">
    <header><p className="text-sm font-semibold text-amber-700">Seller account</p><h1 className="mt-1 text-3xl font-bold">Your shop is temporarily paused</h1><p className="mt-2 text-muted-foreground">{shopName ? `${shopName} is not visible to customers because commission bills are overdue.` : 'Your shop is not visible to customers because commission bills are overdue.'}</p></header>
    <section className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">Total due (overdue bills and fines)</p><p className="mt-1 text-3xl font-bold">{formatPrice(total)}</p>
      <h2 className="mt-5 font-semibold">Bill breakdown</h2>
      {unpaid.length ? <ul className="mt-2 divide-y">{unpaid.map((bill) => <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div>
        <p className="font-medium">{bill.weekLabel || (bill.weekStartDate ? `${formatDate(bill.weekStartDate)} – ${formatDate(bill.billDate)}` : bill.billDate)}</p>
        <p className="text-sm text-muted-foreground">Amount {formatPrice(bill.commissionAmount + Number(bill.videoUploadFees || 0) + Number(bill.adCampaignFees || 0))} · Fine so far {formatPrice(bill.fineAmount)} · Due {formatDate(bill.billDate)}</p>
      </div><Button onClick={() => payBill(bill.id)} disabled={!!busyBillId}>{busyBillId === bill.id ? 'Opening payment…' : 'Pay now'}</Button></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No unpaid bills were found. Check your shop status again or contact support.</p>}
    </section>
    <section className="rounded-xl border bg-card p-5"><h2 className="font-semibold">Steps to reopen your shop</h2><ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-muted-foreground"><li>Pay each overdue bill using its Pay now button.</li><li>Wait for the secure payment confirmation.</li><li>Once all overdue bills and fines are paid, your shop will reopen automatically.</li></ol>
      <div className="mt-4 flex flex-wrap gap-3"><Button variant="outline" onClick={() => checkStatus()} disabled={checking}>{checking ? 'Checking status…' : 'Check status again'}</Button></div>
      {message && <p role="status" className="mt-4 text-sm font-medium">{message}</p>}
      <div className="mt-4"><SupportWhatsAppButton /></div>
    </section>
  </main>;
}
