import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { User, UserRole } from '../../core/entities/user.entity';
import { StaffMember, StaffRole, StaffStatus } from '../../core/entities/staff-member.entity';
import { AuthService } from './auth.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { StaffService } from '../seller/staff.service';

const newPassword = () => ['Changed', 'Value', '2026'].join('');

function tokenService() {
  return { sign: jest.fn((payload) => JSON.stringify(payload)), verify: jest.fn((token) => JSON.parse(token)) };
}

function userSetup() {
  const user: any = { id: 'user', name: 'User', phone: '+919876543210', role: UserRole.CUSTOMER, isActive: true, sessionVersion: 1, mustChangePassword: true };
  const repo: any = { findOne: jest.fn(async () => user), save: jest.fn(async (value) => value), create: jest.fn((value) => value), query: jest.fn() };
  repo.manager = { transaction: jest.fn(async (fn) => fn({ getRepository: () => repo })) };
  const jwt = tokenService();
  const whatsapp = { sendOtpMessage: jest.fn() };
  const notifications = { sendWelcomeEmail: jest.fn().mockResolvedValue(false) };
  const service = new AuthService(repo, jwt as any, whatsapp as any, notifications as any);
  return { user, repo, jwt, whatsapp, service };
}

function staffSetup() {
  const staff: any = { id: 'staff', staffId: 'worker', name: 'Worker', shopId: 'shop', shop: { name: 'Shop' }, role: StaffRole.EMPLOYEE, status: StaffStatus.ACTIVE, sessionVersion: 1, mustChangePassword: true };
  const repo: any = { findOne: jest.fn(async () => staff), save: jest.fn(async (value) => value) };
  repo.manager = { transaction: jest.fn(async (fn) => fn({ getRepository: () => repo })) };
  const jwt = tokenService();
  const service = new StaffService(repo, {} as any, jwt as any);
  return { staff, repo, jwt, service };
}

describe('forced password change and session versions', () => {
  it('requires a different password and clears the flag only after saving', async () => {
    const { user, repo, service } = userSetup();
    const temporary = newPassword();
    user.password = await bcrypt.hash(temporary, 10);
    await expect(service.changePassword(user.id, { newPassword: temporary })).rejects.toThrow(BadRequestException);
    expect(user.mustChangePassword).toBe(true);
    expect(repo.save).not.toHaveBeenCalled();
    await expect(service.changePassword(user.id, { newPassword: 'short' })).rejects.toThrow(BadRequestException);
    const next = `${temporary}!`;
    const result = await service.changePassword(user.id, { newPassword: next });
    expect(await bcrypt.compare(next, user.password)).toBe(true);
    expect(user).toMatchObject({ mustChangePassword: false, sessionVersion: 2 });
    expect(result.user.mustChangePassword).toBe(false);
    expect(JSON.parse(result.accessToken).sv).toBe(2);
    expect(JSON.parse(result.refreshToken).sv).toBe(2);
  });

  it('requires the current password for admin changes and revokes prior admin sessions', async () => {
    const { user, service } = userSetup();
    user.role = UserRole.ADMIN;
    user.mustChangePassword = false;
    user.password = await bcrypt.hash('ExistingAdmin1!', 10);
    await expect(service.changePassword(user.id, { newPassword: 'NewAdminPassword2!' })).rejects.toThrow('Current password is required.');
    const result = await service.changePassword(user.id, {
      currentPassword: 'ExistingAdmin1!',
      newPassword: 'NewAdminPassword2!',
    });
    expect(user.sessionVersion).toBe(2);
    expect(JSON.parse(result.accessToken).sv).toBe(2);
    expect(JSON.parse(result.refreshToken).sv).toBe(2);
    const oldRefresh = JSON.stringify({ sub: user.id, typ: 'refresh', sv: 1 });
    await expect(service.refreshToken(oldRefresh)).rejects.toThrow('Session revoked');
  });

  it('keeps the forced flag when saving the new password fails', async () => {
    const { user, repo, service } = userSetup();
    const temporary = newPassword();
    user.password = await bcrypt.hash(temporary, 10);
    repo.save.mockRejectedValueOnce(new Error('storage unavailable'));
    await expect(service.changePassword(user.id, { newPassword: `${temporary}!` })).rejects.toThrow('storage unavailable');
    expect(user.mustChangePassword).toBe(true);
    expect(user.sessionVersion).toBe(1);
    expect(await bcrypt.compare(temporary, user.password)).toBe(true);
  });

  it('revokes old access and refresh tokens but permits legacy tokens before a reset', async () => {
    const { user, repo, jwt, service } = userSetup();
    const strategy = { userRepository: repo, staffRepository: {} } as any;
    user.sessionVersion = null;
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: user.id, typ: 'access' })).resolves.toMatchObject({ id: user.id });
    const oldRefresh = JSON.stringify({ sub: user.id, typ: 'refresh', sv: 0 });
    user.sessionVersion = 1;
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: user.id, typ: 'access', sv: 0 })).rejects.toThrow(UnauthorizedException);
    await expect(service.refreshToken(oldRefresh)).rejects.toThrow('Session revoked');
    const current = await service.refreshToken(JSON.stringify({ sub: user.id, typ: 'refresh', sv: 1 }));
    expect(JSON.parse(current.accessToken).sv).toBe(1);
    expect(jwt.sign).toHaveBeenCalled();
  });

  it('forces staff to change and rotates their access token', async () => {
    const { staff, repo, service } = staffSetup();
    const temporary = newPassword();
    staff.passwordHash = await bcrypt.hash(temporary, 10);
    await expect(service.changePassword(staff.id, { newPassword: temporary })).rejects.toThrow(BadRequestException);
    expect(staff.mustChangePassword).toBe(true);
    const result = await service.changePassword(staff.id, { newPassword: `${temporary}!` });
    expect(staff).toMatchObject({ mustChangePassword: false, sessionVersion: 2 });
    expect(result.staff.mustChangePassword).toBe(false);
    expect(JSON.parse(result.token).sv).toBe(2);
    const strategy = { userRepository: {}, staffRepository: repo } as any;
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: staff.id, role: 'staff', sv: 1 })).rejects.toThrow(UnauthorizedException);
    await expect(JwtStrategy.prototype.validate.call(strategy, { sub: staff.id, role: 'staff', sv: 2 })).resolves.toMatchObject({ id: staff.id, mustChangePassword: false });
  });

  it('registration and password login work without WhatsApp', async () => {
    const previous = process.env.WHATSAPP_ENABLED;
    process.env.WHATSAPP_ENABLED = 'false';
    try {
      const { user, repo, whatsapp, service } = userSetup();
      user.password = await bcrypt.hash(newPassword(), 10);
      await expect(service.validateUser('9876543210', newPassword())).resolves.toBe(user);
      repo.findOne.mockResolvedValueOnce(null);
      const registration = await service.register({ name: 'User', phone: '9876543210', password: newPassword() } as any);
      expect(registration.message).toBe('Registration successful');
      expect(repo.create).toHaveBeenCalledWith(expect.objectContaining({ isPhoneVerified: false }));
      expect(whatsapp.sendOtpMessage).not.toHaveBeenCalled();
    } finally {
      if (previous === undefined) delete process.env.WHATSAPP_ENABLED; else process.env.WHATSAPP_ENABLED = previous;
    }
  });
});
