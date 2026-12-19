'use client';

import { AlertTriangle } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SellerSupportContact } from '@/components/seller/seller-support-contact';

export function SellerSuspendedScreen({ shopName, reason, note, statusControls }: { shopName?: string; reason?: string | null; note?: string | null; statusControls?: React.ReactNode }) {
  const isCommission = reason === 'commission_overdue';
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-lg border-orange-200 shadow-lg">
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-orange-100">
            <AlertTriangle className="h-8 w-8 text-orange-600" />
          </div>
          <CardTitle className="text-2xl">Your shop has been suspended</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-center text-muted-foreground">
          <p>{shopName ? <><span className="font-semibold text-foreground">{shopName}</span> </> : 'Your shop '}has been temporarily suspended.</p>
          {isCommission ? (
            <p>Your shop is paused because commission bills are unpaid. Pay the overdue amount to reopen your shop automatically.</p>
          ) : (
            <>
              <p>Reason: Other (admin must reopen). Your shop was suspended by LocalKart administration. Contact support if you need help.</p>
              {note?.trim() ? <p className="rounded-md bg-muted p-3 text-left text-foreground"><span className="font-semibold">Admin note:</span> {note}</p> : null}
            </>
          )}
          <p>You cannot accept new orders until your shop is reactivated.</p>
          {statusControls}
          <SellerSupportContact />
          <Button variant="outline" asChild className="w-full">
            <Link href="/">Return to homepage</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
