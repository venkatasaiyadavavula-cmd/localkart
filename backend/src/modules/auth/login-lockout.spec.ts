import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { StaffService } from '../seller/staff.service';
import { UserRole } from '../../core/entities/user.entity';
import { StaffRole, StaffStatus } from '../../core/entities/staff-member.entity';

jest.mock('bcrypt', () => ({ __esModule: true, default: { compare: jest.fn(), hash: jest.fn() }, compare: jest.fn(), hash: jest.fn() }));

const generic = 'Invalid credentials or too many attempts. Try again later.';
function userHarness(role: UserRole = UserRole.CUSTOMER, exists = true) {
  const user: any = {
    id: 'user-1', name: 'Test', phone: '+919876543210', role, isActive: true,
    password: 'stored_hash', failedLoginAttempts: 0, loginLockedUntil: null,
    sessionVersion: 1, mustChangePassword: false,
  };
  const repo: any = {
    findOne: jest.fn(async () => exists ? user : null),
    save: jest.fn(async (value: any) => Object.assign(user, value)),
  };
  repo.manager = { transaction: jest.fn((fn: (manager: any) => Promise<any>) => fn({ getRepository: () => repo })) };
  const service = new AuthService(repo, {} as any, {} as any, {} as any);
  jest.spyOn((service as any).logger, 'warn').mockImplementation();
  return { service, repo, user };
}

function staffHarness(exists = true) {
  const staff: any = {
    id: 'staff-1', staffId: 'team01', name: 'Staff', shopId: 'shop-1', shop: { name: 'Shop' },
    role: StaffRole.EMPLOYEE, status: StaffStatus.ACTIVE, passwordHash: 'stored_hash',
    failedLoginAttempts: 0, loginLockedUntil: null, sessionVersion: 1,
  };
  const repo: any = {
    findOne: jest.fn(async () => exists ? staff : null),
    save: jest.fn(async (value: any) => Object.assign(staff, value)),
  };
  repo.manager = { transaction: jest.fn((fn: (manager: any) => Promise<any>) => fn({ getRepository: () => repo })) };
  const service = new StaffService(repo, {} as any, { sign: jest.fn(() => 'staff-token') } as any);
  jest.spyOn((service as any).logger, 'warn').mockImplementation();
  return { service, repo, staff };
}

describe('account-based login lockout', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each([UserRole.CUSTOMER, UserRole.SELLER])('locks %s after five failures', async (role) => {
    const h = userHarness(role);
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    for (let attempt = 0; attempt < 5; attempt += 1) await expect(h.service.validateUser('9876543210', 'never-log-password')).resolves.toBeNull();
    expect(h.user.failedLoginAttempts).toBe(5);
    expect(h.user.loginLockedUntil.getTime()).toBeGreaterThan(Date.now());
    expect((h.service as any).logger.warn).toHaveBeenCalledWith(`Login account locked userId=user-1 role=${role}`);
    expect(JSON.stringify((h.service as any).logger.warn.mock.calls)).not.toContain('never-log-password');
  });

  it('locks admin after three failures', async () => {
    const h = userHarness(UserRole.ADMIN);
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    for (let attempt = 0; attempt < 3; attempt += 1) await h.service.validateUser('9876543210', 'invalid');
    expect(h.user.failedLoginAttempts).toBe(3);
    expect(h.user.loginLockedUntil).toBeInstanceOf(Date);
  });

  it('counts staff failures per staff account and locks after five', async () => {
    const h = staffHarness();
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(h.service.staffLogin('team01', 'not-secret')).rejects.toThrow(generic);
    }
    expect(h.staff.failedLoginAttempts).toBe(5);
    expect(h.staff.loginLockedUntil.getTime()).toBeGreaterThan(Date.now());
    expect((h.service as any).logger.warn).toHaveBeenCalledWith('Login account locked userId=staff-1 role=staff');
    expect(JSON.stringify((h.service as any).logger.warn.mock.calls)).not.toContain('not-secret');
  });

  it('resets failures after a successful login', async () => {
    const h = userHarness();
    h.user.failedLoginAttempts = 4;
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(h.service.validateUser('9876543210', 'correct')).resolves.toBe(h.user);
    expect(h.user.failedLoginAttempts).toBe(0);
    expect(h.user.loginLockedUntil).toBeNull();
  });

  it('rejects a correct password while the account is still locked without checking it', async () => {
    const h = userHarness();
    h.user.failedLoginAttempts = 5;
    h.user.loginLockedUntil = new Date(Date.now() + 60_000);
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(h.service.validateUser('9876543210', 'correct-password')).resolves.toBeNull();
    expect(bcrypt.compare).not.toHaveBeenCalled();
  });

  it('uses the same generic response for unknown users, wrong passwords, locked users, and unknown staff ids', async () => {
    const known = userHarness();
    const unknown = userHarness(UserRole.CUSTOMER, false);
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    const controller = new AuthController(known.service);
    const errors: string[] = [];
    for (const service of [known.service, unknown.service]) {
      try { await new AuthController(service).login({ phone: '9876543210', password: 'secret' } as any); }
      catch (error) { errors.push((error as UnauthorizedException).message); }
    }
    known.user.loginLockedUntil = new Date(Date.now() + 60_000);
    try { await controller.login({ phone: '9876543210', password: 'correct' } as any); }
    catch (error) { errors.push((error as UnauthorizedException).message); }
    const missingStaff = staffHarness(false);
    try { await missingStaff.service.staffLogin('missing', 'secret'); }
    catch (error) { errors.push((error as UnauthorizedException).message); }
    expect(errors).toEqual([generic, generic, generic, generic]);
  });

  it('serializes simultaneous failed logins so no increments are lost', async () => {
    const h = userHarness();
    let tail = Promise.resolve();
    h.repo.manager.transaction = jest.fn((fn: (manager: any) => Promise<any>) => {
      const current = tail.then(() => fn({ getRepository: () => h.repo }));
      tail = current.then(() => undefined, () => undefined);
      return current;
    });
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    await Promise.all(Array.from({ length: 8 }, () => h.service.validateUser('9876543210', 'wrong')));
    expect(h.user.failedLoginAttempts).toBe(5);
    expect(h.user.loginLockedUntil).toBeInstanceOf(Date);
    expect(bcrypt.compare).toHaveBeenCalledTimes(5);
  });
});
