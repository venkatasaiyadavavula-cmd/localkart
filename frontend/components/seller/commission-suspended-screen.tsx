'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { formatPrice, unwrapApiData } from '@/lib/utils';
import type { CommissionBillsData } from '@/types/api';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';

export function CommissionSuspendedScreen({ shopName }: { shopName?: string }) {
  const client = useQueryClient();
  const [message, setMessage] = useState('');
  const { data } = useQuery<CommissionBillsData>({
    queryKey: ['commission-bills'],
    queryFn: async () => { const { data } = await apiClient.get('/commission/my-bills?limit=100'); return unwrapApiData<CommissionBillsData>(data); },
    refetchInterval: 5000,
  });
  const bills = data?.bills ?? [];
  const unpaid = bills.filter((bill) => bill.status !== 'paid');
  const total = unpaid.reduce((sum, bill) => sum + Number(bill.totalDue ?? Number(bill.commissionAmount) + Number(bill.fineAmount) + Number(bill.videoUploadFees || 0) + Number(bill.adCampaignFees || 0)), 0);

  async function payBill(billId: string) {
    setMessage('Opening secure payment…');
    const { data: response } = await apiClient.post(`/commission/pay/${billId}`, {});
    const order = unwrapApiData<any>(response) ?? response;
    const open = () => {
      if (!window.Razorpay) { setMessage('Secure payment could not be opened. Please retry.'); return; }
      const checkout = new window.Razorpay({
        key: order.key || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        amount: order.amount,
        currency: order.currency || 'INR',
        name: 'LocalKart',
        description: `Commission bill ${billId}`,
        order_id: order.razorpayOrderId,
        handler: async (result: any) => {
          await apiClient.post(`/commission/verify/${billId}`, {
            razorpayPaymentId: result.razorpay_payment_id,
            razorpayOrderId: result.razorpay_order_id,
            razorpaySignature: result.razorpay_signature,
          });
          setMessage('Payment received. Your shop is back on LocalKart.');
          toast.success('Payment received. Your shop is back on LocalKart.');
          await Promise.all([
            client.invalidateQueries({ queryKey: ['seller', 'shop', 'suspend-gate'] }),
            client.invalidateQueries({ queryKey: ['commission-bills'] }),
          ]);
        },
        modal: { ondismiss: () => setMessage('Payment was not completed. You can retry when ready.') },
      });
      checkout.open();
    };
    if (window.Razorpay) open();
    else {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = open;
      script.onerror = () => setMessage('Secure payment could not be opened. Please retry.');
      document.body.appendChild(script);
    }
  }

  return <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col gap-5 p-5 md:p-10">
    <header><p className="text-sm font-semibold text-amber-700">Seller account</p><h1 className="mt-1 text-3xl font-bold">Your shop is temporarily paused</h1><p className="mt-2 text-muted-foreground">{shopName ? `${shopName} is not visible to customers while commission bills are overdue.` : 'Your shop is not visible to customers while commission bills are overdue.'}</p></header>
    <section className="rounded-xl border bg-card p-5"><p className="text-sm text-muted-foreground">Total due (unpaid bills and fines)</p><p className="mt-1 text-3xl font-bold">{formatPrice(total)}</p>
      <h2 className="mt-5 font-semibold">Bill breakdown</h2>
      {unpaid.length ? <ul className="mt-2 divide-y">{unpaid.map((bill) => <li key={bill.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><div><p className="font-medium">{bill.weekLabel || bill.billDate}</p><p className="text-sm text-muted-foreground">Commission {formatPrice(bill.commissionAmount)} · Video charges {formatPrice(bill.videoUploadFees || 0)} · Ad charges {formatPrice(bill.adCampaignFees || 0)} · Fine {formatPrice(bill.fineAmount)} · Total {formatPrice(bill.totalDue ?? Number(bill.commissionAmount) + Number(bill.fineAmount) + Number(bill.videoUploadFees || 0) + Number(bill.adCampaignFees || 0))}</p></div><Button onClick={() => payBill(bill.id)}>Pay now</Button></li>)}</ul> : <p className="mt-3 text-sm text-muted-foreground">No unpaid bills found. Refresh the page to check your shop status.</p>}
    </section>
    <section className="rounded-xl border bg-card p-5"><h2 className="font-semibold">Steps to reopen your shop</h2><ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-muted-foreground"><li>Pay each overdue commission bill using its Pay now button.</li><li>Wait for the secure payment confirmation.</li><li>Your shop reopens automatically as soon as all overdue bills and fines are paid.</li></ol>{message && <p role="status" className="mt-4 text-sm font-medium">{message}</p>}</section>
  </main>;
}
