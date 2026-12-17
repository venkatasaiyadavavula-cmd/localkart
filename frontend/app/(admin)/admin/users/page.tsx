'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { AdminPagination } from '@/components/admin/admin-pagination';
import { AdminPasswordResetDialog, type ResetTarget } from '@/components/admin/admin-password-reset-dialog';
import { ErrorState } from '@/components/ui/error-state';
import { useAdminUsers } from '@/hooks/use-admin-users';

export default function AdminUsersPage() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState('');
  const [role, setRole] = useState<'all' | 'customer' | 'seller' | 'staff'>('all');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<ResetTarget | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => { setApplied(search.trim()); setPage(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isError, refetch } = useAdminUsers({ page, limit: 20, search: applied, role });

  return <div className="space-y-6">
    <div>
      <h1 className="font-heading text-2xl font-bold">Users</h1>
      <p className="text-sm text-muted-foreground">Search customer, seller, and staff accounts by phone. Administrator accounts cannot be reset here.</p>
    </div>
    <Card><CardContent className="grid gap-4 p-4 sm:grid-cols-3">
      <form className="space-y-2 sm:col-span-2" onSubmit={(e) => { e.preventDefault(); setApplied(search.trim()); setPage(1); }}>
        <Label htmlFor="user-search">Search by phone</Label>
        <div className="flex gap-2">
          <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input id="user-search" className="pl-9" placeholder="Phone, name, email, or staff ID" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <Button type="submit">Search</Button>
        </div>
      </form>
      <div className="space-y-2"><Label htmlFor="user-role">Role</Label><select id="user-role" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={role} onChange={(e) => { setRole(e.target.value as typeof role); setPage(1); }}><option value="all">All accounts</option><option value="customer">Customer</option><option value="seller">Seller</option><option value="staff">Staff</option></select></div>
    </CardContent></Card>
    {isError ? <ErrorState onRetry={() => refetch()} /> : <Card><CardContent className="p-0">
      <Table><TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Phone</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Actions</TableHead></TableRow></TableHeader>
        <TableBody>{isLoading ? <TableRow><TableCell colSpan={5}>Loading accounts…</TableCell></TableRow> : !data?.data.length ? <TableRow><TableCell colSpan={5} className="h-24 text-center text-muted-foreground">No accounts found.</TableCell></TableRow> : data.data.map((user) => <TableRow key={`${user.role}-${user.id}`}>
          <TableCell className="font-medium">{user.name}{user.staffId && <div className="text-xs text-muted-foreground">@{user.staffId}{user.shopName ? ` · ${user.shopName}` : ''}</div>}</TableCell>
          <TableCell>{user.phone}</TableCell><TableCell className="capitalize">{user.role}</TableCell><TableCell><Badge variant={user.isActive ? 'default' : 'secondary'}>{user.isActive ? 'Active' : 'Inactive'}</Badge></TableCell>
          <TableCell className="text-right"><Button type="button" variant="outline" size="sm" onClick={() => setTarget(user)}><KeyRound className="mr-2 h-4 w-4" /> Reset password</Button></TableCell>
        </TableRow>)}</TableBody>
      </Table>
      {data?.meta && <AdminPagination page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} limit={data.meta.limit} onPageChange={setPage} />}
    </CardContent></Card>}
    {target && <AdminPasswordResetDialog key={`${target.role}-${target.id}`} target={target} onClose={() => setTarget(null)} />}
  </div>;
}
