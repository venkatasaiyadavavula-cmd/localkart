'use client';

import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { AlertTriangle, CalendarClock, IndianRupee, RefreshCw, Wrench, MessageCircle } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/error-state';
import {
  useAdminCommissions,
  type AdminBillStatusFilter,
} from '@/hooks/use-admin-commissions';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { formatPrice, formatDate } from '@/lib/utils';
import type { AdminCommissionBill } from '@/types/api';
import { whatsappReminderUrl } from '@/lib/commission-ui';
import { ShopSuspensionDialog, type ManualSuspensionReason } from '@/components/admin/shop-suspension-dialog';

const statusColors: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  overdue: 'bg-red-100 text-red-800',
  paid: 'bg-green-100 text-green-800',
};

export default function AdminCommissionsPage() {
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<AdminBillStatusFilter>('all');
  const [page, setPage] = useState(1);
  const [selectedBill, setSelectedBill] = useState<AdminCommissionBill | null>(null);
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [showMarkPaidDialog, setShowMarkPaidDialog] = useState(false);
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [confirmFines, setConfirmFines] = useState(false);
  const [suspensionTarget, setSuspensionTarget] = useState<{ shopId: string; shopName: string; shopStatus: string } | null>(null);
  const [suspensionError, setSuspensionError] = useState('');
  const [suspensionBusy, setSuspensionBusy] = useState(false);

  const billParams = useMemo(
    () => ({ status: statusFilter, page, limit: 20 }),
    [statusFilter, page],
  );

  const {
    summary,
    bills,
    billsMeta,
    isLoading,
    isError,
    refetch,
    markBillPaid,
    generateWeeklyBills,
    applyOverdueFines,
    isMarkingPaid,
    isGeneratingBills,
    isApplyingFines,
  } = useAdminCommissions(billParams);

  const changeShopSuspension = async (seller: { shopId: string; shopName: string; shopStatus: string }) => {
    if (seller.shopStatus !== 'suspended') {
      setSuspensionError('');
      setSuspensionTarget(seller);
      return;
    }
    if (!window.confirm(`Reactivate ${seller.shopName}?`)) return;
    try {
      await apiClient.post(`/commission/admin/shops/${seller.shopId}/reactivate`, {});
      toast.success('Shop reactivated.');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'commission-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'commission-bills'] }),
      ]);
    } catch { toast.error('Failed to reactivate shop.'); }
  };

  const submitSuspension = async (reason: ManualSuspensionReason, note?: string) => {
    if (!suspensionTarget) return;
    setSuspensionBusy(true);
    setSuspensionError('');
    try {
      await apiClient.post(`/commission/admin/shops/${suspensionTarget.shopId}/suspend`, { reason, note });
      toast.success('Shop suspended.');
      setSuspensionTarget(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'commission-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'commission-bills'] }),
      ]);
    } catch (error: any) {
      const message = error?.response?.data?.message;
      setSuspensionError(Array.isArray(message) ? message.join(' ') : message || 'Could not suspend this shop. Choose “Other (admin must reopen)” if there is nothing to pay.');
    } finally { setSuspensionBusy(false); }
  };

  const openMarkPaid = (bill: AdminCommissionBill) => {
    setSelectedBill(bill);
    setPaymentRef('');
    setPaymentNote('');
    setShowMarkPaidDialog(true);
  };

  const handleMarkPaid = async () => {
    if (!selectedBill) return;
    try {
      await markBillPaid(selectedBill.id, paymentRef || undefined, paymentNote || undefined);
      toast.success('Bill marked as paid');
      setShowMarkPaidDialog(false);
      setSelectedBill(null);
    } catch {
      toast.error('Failed to mark bill as paid');
    }
  };

  const handleGenerateBills = async () => {
    try {
      const result = (await generateWeeklyBills()) as { success?: boolean; message?: string };
      // Outside Friday (IST) the server creates nothing and says why.
      if (result?.success === false) toast.info(result.message, { duration: 10000 });
      else toast.success(result?.message ?? 'Weekly bills generated');
      setConfirmGenerate(false);
    } catch {
      toast.error('Failed to generate weekly bills');
    }
  };

  const handleApplyFines = async () => {
    try {
      const result = await applyOverdueFines();
      toast.success(
        `Overdue fines applied (${(result as { overdueBillCount?: number })?.overdueBillCount ?? 0} overdue bills)`,
      );
      setConfirmFines(false);
    } catch {
      toast.error('Failed to apply overdue fines');
    }
  };

  if (isError) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground">Commission Billing</h1>
          <p className="text-muted-foreground">
            Weekly Friday–Thursday commission bills · Generated Friday 12 AM · Due end of Friday · ₹25/day fine from Saturday
          </p>
        </div>
        <ErrorState onRetry={() => refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <h1 className="font-heading text-2xl font-bold text-foreground">Commission Billing</h1>
          <p className="text-muted-foreground">
            Weekly Friday–Thursday commission bills · Generated Friday 12 AM · Due end of Friday · ₹25/day fine from Saturday
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isLoading}
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmGenerate(true)}
            disabled={isGeneratingBills}
          >
            <CalendarClock className="mr-2 h-4 w-4" />
            {isGeneratingBills ? 'Generating…' : 'Generate bills'}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setConfirmFines(true)}
            disabled={isApplyingFines}
          >
            <Wrench className="mr-2 h-4 w-4" />
            {isApplyingFines ? 'Running…' : 'Apply fines'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {isLoading ? (
          Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)
        ) : (
          <>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Total outstanding
                </CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-2 text-2xl font-bold">
                <IndianRupee className="h-5 w-5 text-red-600" />
                {formatPrice(summary?.totalOutstanding ?? 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Overdue (shops / bills)
                </CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-2 text-2xl font-bold">
                <AlertTriangle className="h-5 w-5 text-amber-600" />
                {summary?.overdueShopCount ?? 0} / {summary?.overdueBillCount ?? 0}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">
                  Collected (week / month)
                </CardTitle>
              </CardHeader>
              <CardContent className="text-lg font-bold leading-tight">
                {formatPrice(summary?.collectedThisWeek ?? 0)}
                <span className="mx-1 text-muted-foreground">/</span>
                {formatPrice(summary?.collectedThisMonth ?? 0)}
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Bills this week</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{summary?.billsGeneratedThisWeek ?? 0}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Accrued, not billed</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{formatPrice(summary?.totalAccruedCommission ?? 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Unpaid bills</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{formatPrice(summary?.unpaidBillAmount ?? 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Overdue amount (before fines)</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{formatPrice(summary?.overdueAmount ?? 0)}</CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">Overdue fines</CardTitle></CardHeader>
              <CardContent className="text-2xl font-bold">{formatPrice(summary?.overdueFineAmount ?? 0)}</CardContent>
            </Card>
          </>
        )}
      </div>

      <Card>
        <CardHeader><CardTitle>Accrued commission by seller</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Shop</TableHead><TableHead>Seller</TableHead><TableHead>Phone</TableHead><TableHead className="text-right">Delivered orders</TableHead><TableHead className="text-right">Not billed</TableHead><TableHead>Shop access</TableHead></TableRow></TableHeader>
            <TableBody>
              {(summary?.accruedBySeller ?? []).length === 0 ? (
                <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">No unbilled delivered-order commission.</TableCell></TableRow>
              ) : summary?.accruedBySeller.map((seller) => (
                <TableRow key={seller.shopId}>
                  <TableCell className="font-medium">{seller.shopName}{seller.shopStatus === 'suspended' && <p className="mt-1 text-xs font-normal text-muted-foreground">Suspended: {seller.suspensionReason === 'commission_overdue' ? 'Unpaid commission' : 'Other (admin must reopen)'}</p>}</TableCell>
                  <TableCell>{seller.sellerName || '—'}</TableCell>
                  <TableCell>{seller.sellerPhone || '—'}</TableCell>
                  <TableCell className="text-right">{seller.orderCount}</TableCell>
                  <TableCell className="text-right font-semibold">{formatPrice(seller.commissionAmount)}</TableCell>
                  <TableCell><Button size="sm" variant="outline" onClick={() => changeShopSuspension(seller)}>{seller.shopStatus === 'suspended' ? 'Reactivate' : 'Suspend'}</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Overdue and at risk</CardTitle></CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader><TableRow><TableHead>Shop / seller</TableHead><TableHead>Phone</TableHead><TableHead>Week / due</TableHead><TableHead className="text-right">Amount</TableHead><TableHead className="text-right">Fine</TableHead><TableHead className="text-right">Days late</TableHead><TableHead>Reminder</TableHead></TableRow></TableHeader>
            <TableBody>
              {(summary?.atRiskBills ?? []).length === 0 ? (
                <TableRow><TableCell colSpan={7} className="h-20 text-center text-muted-foreground">No unpaid bills are due today or overdue.</TableCell></TableRow>
              ) : summary?.atRiskBills.map((bill) => (
                <TableRow key={bill.id}>
                  <TableCell><p className="font-medium">{bill.shopName}</p><p className="text-xs text-muted-foreground">{bill.sellerName}</p></TableCell>
                  <TableCell>{bill.sellerPhone || '—'}</TableCell>
                  <TableCell><p>{bill.weekLabel}</p><p className="text-xs text-muted-foreground">Due {formatDate(bill.billDate)}</p></TableCell>
                  <TableCell className="text-right">{formatPrice(bill.amount)}</TableCell>
                  <TableCell className="text-right">{formatPrice(bill.fineAmount)}</TableCell>
                  <TableCell className="text-right">{bill.daysOverdue}</TableCell>
                  <TableCell>
                    {bill.sellerPhone ? <Button asChild size="sm" variant="outline"><a href={whatsappReminderUrl(bill)} target="_blank" rel="noreferrer"><MessageCircle className="mr-1 h-4 w-4" />Remind on WhatsApp</a></Button> : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Shop suspension audit log</CardTitle></CardHeader>
        <CardContent className="p-0"><Table><TableHeader><TableRow><TableHead>Time</TableHead><TableHead>Shop ID</TableHead><TableHead>Action</TableHead><TableHead>Reason</TableHead><TableHead>Note</TableHead><TableHead>Admin ID</TableHead></TableRow></TableHeader><TableBody>
          {(summary?.suspensionAudit ?? []).length === 0 ? <TableRow><TableCell colSpan={6} className="h-16 text-center text-muted-foreground">No suspension changes recorded.</TableCell></TableRow> : summary?.suspensionAudit.map((entry) => <TableRow key={entry.id}><TableCell>{formatDate(entry.createdAt)}</TableCell><TableCell className="font-mono text-xs">{entry.shopId}</TableCell><TableCell>{entry.action}</TableCell><TableCell>{entry.reason === 'commission_overdue' ? 'Unpaid commission' : 'Other (admin must reopen)'}</TableCell><TableCell>{entry.note || '—'}</TableCell><TableCell className="font-mono text-xs">{entry.adminId ?? 'Automatic'}</TableCell></TableRow>)}
        </TableBody></Table></CardContent>
      </Card>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Tabs
          value={statusFilter}
          onValueChange={(v) => {
            setStatusFilter(v as AdminBillStatusFilter);
            setPage(1);
          }}
        >
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="overdue">Overdue</TabsTrigger>
            <TabsTrigger value="paid">Paid</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Weekly commission bills</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Shop</TableHead>
                <TableHead>Week</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Commission</TableHead>
                <TableHead className="text-right">Video uploads</TableHead>
                <TableHead className="text-right">Ad campaigns</TableHead>
                <TableHead className="text-right">Fine</TableHead>
                <TableHead className="text-right">Total due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Due date</TableHead>
                <TableHead>Paid at</TableHead>
                <TableHead>Payment ID</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={13}>
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : bills.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={13} className="h-32 text-center text-muted-foreground">
                    No commission bills found for this filter
                  </TableCell>
                </TableRow>
              ) : (
                bills.map((bill) => (
                  <TableRow key={bill.id}>
                    <TableCell className="font-medium">{bill.shop?.name ?? '—'}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm">{bill.weekLabel}</TableCell>
                    <TableCell className="text-right">{bill.orderCount}</TableCell>
                    <TableCell className="text-right">{formatPrice(bill.commissionAmount)}</TableCell>
                    <TableCell className="text-right">
                      {Number(bill.videoUploadFees ?? 0) > 0
                        ? formatPrice(bill.videoUploadFees ?? 0)
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {Number(bill.adCampaignFees ?? 0) > 0
                        ? formatPrice(bill.adCampaignFees ?? 0)
                        : '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {bill.fineAmount > 0 ? formatPrice(bill.fineAmount) : '—'}
                    </TableCell>
                    <TableCell className="text-right font-medium">
                      {bill.status === 'paid' ? '—' : formatPrice(bill.totalDue)}
                    </TableCell>
                    <TableCell>
                      <Badge className={statusColors[bill.status] ?? ''}>{bill.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {formatDate(bill.billDate)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm">
                      {bill.paidAt ? formatDate(bill.paidAt) : '—'}
                    </TableCell>
                    <TableCell className="max-w-[140px] truncate text-xs text-muted-foreground">
                      {bill.razorpayPaymentId || bill.adminPaymentRef || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      {bill.status !== 'paid' && (
                        <Button size="sm" variant="outline" onClick={() => openMarkPaid(bill)}>
                          Mark paid
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          {billsMeta && (
            <AdminPagination
              page={billsMeta.page}
              totalPages={billsMeta.totalPages}
              total={billsMeta.total}
              limit={billsMeta.limit}
              onPageChange={setPage}
            />
          )}
        </CardContent>
      </Card>

      <Dialog open={showMarkPaidDialog} onOpenChange={setShowMarkPaidDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark bill as paid</DialogTitle>
            <DialogDescription>
              Record manual reconciliation for{' '}
              <strong>{selectedBill?.shop?.name}</strong> ({selectedBill?.weekLabel}). Total due:{' '}
              {formatPrice(selectedBill?.totalDue ?? 0)}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="paymentRef">Payment reference (optional)</Label>
              <Input
                id="paymentRef"
                placeholder="UPI ref, Razorpay pay_…, bank txn id"
                value={paymentRef}
                onChange={(e) => setPaymentRef(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="paymentNote">Note (optional)</Label>
              <Textarea
                id="paymentNote"
                placeholder="How/when payment was received"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowMarkPaidDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleMarkPaid} disabled={isMarkingPaid}>
              {isMarkingPaid ? 'Saving…' : 'Confirm paid'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmGenerate} onOpenChange={setConfirmGenerate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Generate weekly bills?</AlertDialogTitle>
            <AlertDialogDescription>
              This runs the same Friday 12 AM job and only creates bills on a Friday (IST): one bill per shop for
              delivered orders up to Thursday that are not yet billed. Existing bills are not duplicated.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleGenerateBills} disabled={isGeneratingBills}>
              {isGeneratingBills ? 'Generating…' : 'Generate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmFines} onOpenChange={setConfirmFines}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Apply overdue fines now?</AlertDialogTitle>
            <AlertDialogDescription>
              This runs the daily fines job: unpaid bills past Friday due date get ₹25/day added and
              move to overdue status.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleApplyFines} disabled={isApplyingFines}>
              {isApplyingFines ? 'Running…' : 'Apply fines'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ShopSuspensionDialog
        open={!!suspensionTarget}
        onOpenChange={(open) => { if (!open) setSuspensionTarget(null); }}
        shopName={suspensionTarget?.shopName ?? ''}
        busy={suspensionBusy}
        error={suspensionError}
        onConfirm={submitSuspension}
      />
    </div>
  );
}
