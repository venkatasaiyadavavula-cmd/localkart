import { UserLoginLockout0341700000000034 } from '../../src/migrations/034_user_login_lockout';

describe('user and staff login lockout migration', () => {
  it('adds nullable counters and lock expiries with a zero counter default', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new UserLoginLockout0341700000000034().up({ query } as any);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'ALTER TABLE "users" ADD COLUMN "failedLoginAttempts" integer NULL DEFAULT 0',
      'ALTER TABLE "users" ADD COLUMN "loginLockedUntil" timestamptz NULL',
      'ALTER TABLE "staff_members" ADD COLUMN "failedLoginAttempts" integer NULL DEFAULT 0',
      'ALTER TABLE "staff_members" ADD COLUMN "loginLockedUntil" timestamptz NULL',
    ]);
  });

  it('rolls back by dropping only the four added columns', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new UserLoginLockout0341700000000034().down({ query } as any);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual([
      'ALTER TABLE "staff_members" DROP COLUMN "loginLockedUntil"',
      'ALTER TABLE "staff_members" DROP COLUMN "failedLoginAttempts"',
      'ALTER TABLE "users" DROP COLUMN "loginLockedUntil"',
      'ALTER TABLE "users" DROP COLUMN "failedLoginAttempts"',
    ]);
  });
});
