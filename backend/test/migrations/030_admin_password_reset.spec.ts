import { AdminPasswordReset0301700000000030 } from '../../src/migrations/030_admin_password_reset';

describe('admin password reset migration', () => {
  it('adds only nullable state and a password-free audit table', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new AdminPasswordReset0301700000000030().up({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain('ALTER TABLE "users"');
    expect(sql).toContain('ALTER TABLE "staff_members"');
    expect(sql.match(/ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean/g)).toHaveLength(2);
    expect(sql.match(/ADD COLUMN IF NOT EXISTS "sessionVersion" integer/g)).toHaveLength(2);
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "admin_password_reset_audit"');
    expect(sql).toContain('"adminId" uuid NOT NULL');
    expect(sql).toContain('"targetUserId" uuid NOT NULL');
    expect(sql).toContain('"createdAt" timestamptz NOT NULL DEFAULT now()');
    expect(sql).not.toMatch(/DROP|RENAME|ALTER COLUMN|password\s+varchar|temporaryPassword/i);
  });

  it('retains audit and state on rollback', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new AdminPasswordReset0301700000000030().down({ query } as any);
    expect(query).toHaveBeenCalledWith('SELECT 1;');
  });
});
