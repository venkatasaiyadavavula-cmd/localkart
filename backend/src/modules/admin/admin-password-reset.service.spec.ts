import { ForbiddenException, NotFoundException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AdminPasswordResetAudit } from '../../core/entities/admin-password-reset-audit.entity';
import { StaffMember, StaffStatus } from '../../core/entities/staff-member.entity';
import { User, UserRole } from '../../core/entities/user.entity';
import { generateTemporaryPassword } from '../../core/utils/password-security';
import { AdminPasswordResetService } from './admin-password-reset.service';

const admin = { id: 'admin-id', role: UserRole.ADMIN };

function setup() {
  const users = new Map<string, any>();
  const staff = new Map<string, any>();
  const userRepo = { findOne: jest.fn(async ({ where }) => users.get(where.id) ?? null), save: jest.fn(async (user) => user), createQueryBuilder: jest.fn() };
  const staffRepo = { findOne: jest.fn(async ({ where }) => staff.get(where.id) ?? null), save: jest.fn(async (member) => member), createQueryBuilder: jest.fn() };
  const audit = { insert: jest.fn().mockResolvedValue({}) };
  const transaction = jest.fn(async (fn) => fn({ getRepository: (entity: any) => entity === User ? userRepo : entity === StaffMember ? staffRepo : audit }));
  const service = new AdminPasswordResetService(userRepo as any, staffRepo as any, { transaction } as any);
  return { users, staff, userRepo, staffRepo, audit, transaction, service };
}

function queryBuilder(rows: any[] = []) {
  return { select: jest.fn().mockReturnThis(), leftJoin: jest.fn().mockReturnThis(), where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getManyAndCount: jest.fn().mockResolvedValue([rows, rows.length]) };
}

describe('admin-assisted password reset', () => {
  it('generates independent strong temporary passwords', () => {
    const passwords = Array.from({ length: 20 }, () => generateTemporaryPassword());
    expect(new Set(passwords).size).toBe(passwords.length);
    for (const password of passwords) {
      expect(password.length).toBeGreaterThanOrEqual(12);
      expect(password).toMatch(/[a-z]/);
      expect(password).toMatch(/[A-Z]/);
      expect(password).toMatch(/[0-9]/);
      expect(password).toMatch(/[^A-Za-z0-9]/);
    }
  });

  it.each([UserRole.CUSTOMER, UserRole.SELLER])('resets a %s, revokes sessions and audits without storing plaintext', async (role) => {
    const { service, users, userRepo, audit } = setup();
    const user = { id: 'target', role, password: 'prior-hash', lastOtp: 'prior-otp', sessionVersion: 3 };
    users.set(user.id, user);
    const result = await service.resetPassword(admin, user.id, role);
    expect(result.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(user.password).not.toBe(result.temporaryPassword);
    expect(await bcrypt.compare(result.temporaryPassword, user.password)).toBe(true);
    expect(user).toMatchObject({ mustChangePassword: true, sessionVersion: 4, lastOtp: null, lastOtpSentAt: null });
    expect(userRepo.findOne).toHaveBeenCalledWith({ where: { id: user.id }, lock: { mode: 'pessimistic_write' } });
    expect(audit.insert).toHaveBeenCalledWith({ adminId: admin.id, targetUserId: user.id, targetRole: role, createdAt: expect.any(Date) });
    expect(JSON.stringify(audit.insert.mock.calls)).not.toContain(result.temporaryPassword);
  });

  it('resets separate staff accounts and never writes a password to the audit', async () => {
    const { service, staff, staffRepo, audit } = setup();
    const member = { id: 'staff-target', status: StaffStatus.ACTIVE, passwordHash: 'prior-hash', sessionVersion: null };
    staff.set(member.id, member);
    const result = await service.resetPassword(admin, member.id, 'staff');
    expect(await bcrypt.compare(result.temporaryPassword, member.passwordHash)).toBe(true);
    expect(member).toMatchObject({ mustChangePassword: true, sessionVersion: 1 });
    expect(staffRepo.save).toHaveBeenCalledWith(member);
    expect(audit.insert).toHaveBeenCalledWith({ adminId: admin.id, targetUserId: member.id, targetRole: 'staff', createdAt: expect.any(Date) });
    expect(JSON.stringify(audit.insert.mock.calls)).not.toContain(result.temporaryPassword);
  });

  it('rejects non-admin callers before touching storage', async () => {
    const { service, transaction } = setup();
    await expect(service.resetPassword({ id: 'seller', role: UserRole.SELLER }, 'target')).rejects.toThrow(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects admin targets, including explicit admin role and staff-role mismatch', async () => {
    const { service, users, userRepo, audit } = setup();
    const target = { id: 'admin-target', role: UserRole.ADMIN };
    users.set(target.id, target);
    await expect(service.resetPassword(admin, target.id)).rejects.toThrow(ForbiddenException);
    await expect(service.resetPassword(admin, target.id, 'admin')).rejects.toThrow(ForbiddenException);
    await expect(service.resetPassword(admin, target.id, 'staff')).rejects.toThrow(ForbiddenException);
    expect(userRepo.save).not.toHaveBeenCalled();
    expect(audit.insert).not.toHaveBeenCalled();
  });

  it('does not audit an unknown account', async () => {
    const { service, audit } = setup();
    await expect(service.resetPassword(admin, 'missing')).rejects.toThrow(NotFoundException);
    expect(audit.insert).not.toHaveBeenCalled();
  });

  it('does not expose a temporary password if audit insertion fails', async () => {
    const { service, users, audit } = setup();
    const user: any = { id: 'target', role: UserRole.CUSTOMER, password: 'prior-hash', sessionVersion: 0 };
    users.set(user.id, user);
    audit.insert.mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(service.resetPassword(admin, user.id)).rejects.toThrow('audit unavailable');
    expect(user.password).toBe('prior-hash');
    expect(user.mustChangePassword).toBeUndefined();
  });

  it('searches normalized phones across users and staff while excluding admins', async () => {
    const { service, userRepo, staffRepo } = setup();
    const users = queryBuilder([{ id: 'u', name: 'User', phone: '+919876543210', role: UserRole.SELLER, createdAt: new Date() }]);
    const staff = queryBuilder([{ id: 's', name: 'Worker', phone: '9876543210', staffId: 'worker', status: StaffStatus.ACTIVE, createdAt: new Date() }]);
    userRepo.createQueryBuilder.mockReturnValue(users);
    staffRepo.createQueryBuilder.mockReturnValue(staff);
    const result = await service.listUsers({ search: '+91 98765-43210', page: 1, limit: 20 });
    expect(users.where).toHaveBeenCalledWith('account.role IN (:...roles)', { roles: [UserRole.CUSTOMER, UserRole.SELLER] });
    expect(users.andWhere).toHaveBeenCalledWith(expect.stringContaining('account.phone ILIKE'), expect.objectContaining({ phoneTerm: '%9876543210%' }));
    expect(staff.andWhere).toHaveBeenCalledWith(expect.stringContaining('account.phone ILIKE'), expect.objectContaining({ phoneTerm: '%9876543210%' }));
    expect(result.data.map((row) => row.role)).toEqual(expect.arrayContaining(['seller', 'staff']));
    expect(result.meta.total).toBe(2);
  });
});
