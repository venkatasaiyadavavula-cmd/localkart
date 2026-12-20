import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthService } from './auth.service';
import { User, UserRole } from '../../core/entities/user.entity';
import { StaffMember } from '../../core/entities/staff-member.entity';
import { JwtStrategy } from './strategies/jwt.strategy';

jest.mock('bcrypt', () => ({ __esModule: true, default: { compare: jest.fn(), hash: jest.fn() }, compare: jest.fn(), hash: jest.fn() }));

const invalidCredentials = 'Invalid credentials or too many attempts. Try again later.';
const alreadyRegistered = 'User with this phone or email already exists';

function harness({ role = UserRole.CUSTOMER, exists = true, staffExists = false } = {}) {
  const user: any = {
    id: 'customer-1', name: 'Customer', phone: '+919876543210', email: 'customer@example.com',
    role, password: 'password-hash', isActive: true, sessionVersion: 4,
    failedLoginAttempts: 0, loginLockedUntil: null,
  };
  const staff: any = staffExists ? { id: 'staff-1', phone: '+919876543210' } : null;
  const userRepo: any = {
    findOne: jest.fn(async () => exists ? user : null),
    save: jest.fn(async (value: any) => Object.assign(user, value)),
    create: jest.fn((value: any) => ({ id: 'new-customer', ...value })),
  };
  const staffRepo: any = { findOne: jest.fn(async () => staff) };
  const manager: any = {
    getRepository: jest.fn((entity: unknown) => entity === User ? userRepo : staffRepo),
    transaction: jest.fn(async (work: (tx: any) => Promise<any>) => work(manager)),
  };
  userRepo.manager = manager;
  const cartService = { clearCart: jest.fn().mockResolvedValue({ message: 'Cart cleared' }) };
  const jwt: any = {
    sign: jest.fn((payload: any) => JSON.stringify(payload)),
    verify: jest.fn((token: string) => JSON.parse(token)),
  };
  const notifications: any = { sendWelcomeEmail: jest.fn().mockResolvedValue(true) };
  const service = new AuthService(userRepo, jwt, {} as any, notifications, cartService as any);
  jest.spyOn((service as any).logger, 'warn').mockImplementation();
  jest.spyOn((service as any).logger, 'log').mockImplementation();
  return { service, userRepo, staffRepo, manager, cartService, user, staff, jwt };
}

describe('customer-to-seller conversion', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks the seller signup UI to start password-confirmed conversion for a customer phone', async () => {
    const h = harness();
    await expect(h.service.register({
      name: 'New seller', phone: '9876543210', password: 'new-entry-password', role: UserRole.SELLER,
    } as any)).resolves.toEqual({ conversionRequired: true });
    expect(h.userRepo.save).not.toHaveBeenCalled();
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it('verifies the existing password, converts transactionally, clears the cart and issues fresh versioned tokens', async () => {
    const h = harness();
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    const result = await h.service.convertCustomerToSeller('9876543210', 'existing-password', true);
    expect(h.manager.transaction).toHaveBeenCalledTimes(1);
    expect(h.userRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: { phone: '+919876543210' },
      lock: { mode: 'pessimistic_write' },
    }));
    expect(h.cartService.clearCart).toHaveBeenCalledWith(h.user.id);
    expect(h.userRepo.save).toHaveBeenCalledTimes(1);
    expect(h.user).toMatchObject({ role: UserRole.SELLER, sessionVersion: 5, failedLoginAttempts: 0, loginLockedUntil: null });
    expect(JSON.parse(result.accessToken).sv).toBe(5);
    expect(JSON.parse(result.refreshToken).sv).toBe(5);
    const log = JSON.parse(((h.service as any).logger.log as jest.Mock).mock.calls[0][0]);
    expect(log).toMatchObject({ event: 'customer_converted_to_seller', userId: 'customer-1', oldRole: 'customer', newRole: 'seller' });
    expect(new Date(log.at).toISOString()).toBe(log.at);
    await expect(h.service.refreshToken(JSON.stringify({ sub: h.user.id, typ: 'refresh', sv: 4 }))).rejects.toThrow('Session revoked');
    const strategy = { userRepository: { findOne: jest.fn().mockResolvedValue(h.user) }, staffRepository: {} } as any;
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: h.user.id, typ: 'access', sv: 4 })).rejects.toThrow('Session revoked');
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: h.user.id, typ: 'access', sv: 5 })).resolves.toMatchObject({ id: h.user.id, role: UserRole.SELLER });
  });

  it('counts incorrect conversion passwords toward the customer lockout and rejects the correct password while locked', async () => {
    const h = harness();
    (bcrypt.compare as jest.Mock).mockResolvedValue(false);
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await expect(h.service.convertCustomerToSeller('9876543210', 'incorrect-password', true)).rejects.toThrow(invalidCredentials);
    }
    expect(h.user.failedLoginAttempts).toBe(5);
    expect(h.user.loginLockedUntil.getTime()).toBeGreaterThan(Date.now());
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    await expect(h.service.convertCustomerToSeller('9876543210', 'correct-password', true)).rejects.toThrow(invalidCredentials);
    expect(bcrypt.compare).toHaveBeenCalledTimes(5);
    expect(h.user.role).toBe(UserRole.CUSTOMER);
    expect(h.cartService.clearCart).not.toHaveBeenCalled();
  });

  it.each([UserRole.ADMIN, UserRole.SELLER])('does not convert a %s account and returns the existing-account response', async (role) => {
    const h = harness({ role });
    await expect(h.service.convertCustomerToSeller('9876543210', 'password', true)).rejects.toThrow(new BadRequestException(alreadyRegistered));
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(h.cartService.clearCart).not.toHaveBeenCalled();
    expect(h.userRepo.save).not.toHaveBeenCalled();
  });

  it('does not convert when the phone belongs to a staff account', async () => {
    const h = harness({ staffExists: true });
    await expect(h.service.convertCustomerToSeller('9876543210', 'password', true)).rejects.toThrow(alreadyRegistered);
    expect(h.staffRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: [{ phone: '9876543210' }, { phone: '+919876543210' }],
    }));
    expect(bcrypt.compare).not.toHaveBeenCalled();
    expect(h.cartService.clearCart).not.toHaveBeenCalled();
  });

  it('is safe under concurrent conversion requests: one converts and one observes the new seller role', async () => {
    const h = harness();
    let tail = Promise.resolve();
    h.manager.transaction = jest.fn((work: (tx: any) => Promise<any>) => {
      const current = tail.then(() => work(h.manager));
      tail = current.then(() => undefined, () => undefined);
      return current;
    });
    (bcrypt.compare as jest.Mock).mockResolvedValue(true);
    const results = await Promise.allSettled([
      h.service.convertCustomerToSeller('9876543210', 'existing-password', true),
      h.service.convertCustomerToSeller('9876543210', 'existing-password', true),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BadRequestException);
    expect(h.user.role).toBe(UserRole.SELLER);
    expect(h.user.sessionVersion).toBe(5);
    expect(h.userRepo.save).toHaveBeenCalledTimes(1);
    expect(h.cartService.clearCart).toHaveBeenCalledTimes(1);
  });

  it.each([UserRole.CUSTOMER, UserRole.SELLER])('leaves new-phone %s signup behavior unchanged', async (requestedRole) => {
    const h = harness({ exists: false });
    (bcrypt.hash as jest.Mock).mockResolvedValue('new-hash');
    const result = await h.service.register({
      name: 'New user', phone: '9999999999', password: 'new-password', role: requestedRole,
    } as any);
    expect(result).toMatchObject({ message: 'Registration successful', user: { role: UserRole.CUSTOMER } });
    expect(h.userRepo.save).toHaveBeenCalledTimes(1);
    expect(h.cartService.clearCart).not.toHaveBeenCalled();
  });
});
