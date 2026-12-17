import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtAuthGuard } from './jwt-auth.guard';

function context(path: string, method: string, role: string) {
  const request = { path, url: path, method, user: { role, mustChangePassword: true } };
  return { switchToHttp: () => ({ getRequest: () => request }), getHandler: () => ({}), getClass: () => ({}) } as ExecutionContext;
}

describe('forced password route restriction', () => {
  const guard = new JwtAuthGuard({ getAllAndOverride: () => false } as unknown as Reflector);
  beforeEach(() => jest.spyOn(Object.getPrototypeOf(JwtAuthGuard.prototype), 'canActivate').mockResolvedValue(true));
  afterEach(() => jest.restoreAllMocks());

  it('allows only profile, logout and change for marked customer/seller accounts', async () => {
    await expect(guard.canActivate(context('/api/v1/users/profile', 'GET', 'customer'))).resolves.toBe(true);
    await expect(guard.canActivate(context('/api/v1/auth/change-password', 'POST', 'seller'))).resolves.toBe(true);
    await expect(guard.canActivate(context('/api/v1/auth/logout', 'POST', 'customer'))).resolves.toBe(true);
    await expect(guard.canActivate(context('/api/v1/users/profile', 'PUT', 'customer'))).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(context('/api/v1/orders', 'GET', 'customer'))).rejects.toThrow('Set a new password');
    await expect(guard.canActivate(context('/api/v1/seller/dashboard', 'GET', 'seller'))).rejects.toThrow(ForbiddenException);
  });

  it('keeps staff scoped to their own password and profile endpoints', async () => {
    await expect(guard.canActivate(context('/api/v1/staff/work/password', 'POST', 'staff'))).resolves.toBe(true);
    await expect(guard.canActivate(context('/api/v1/staff/work/me', 'GET', 'staff'))).resolves.toBe(true);
    await expect(guard.canActivate(context('/api/v1/staff/work/orders', 'GET', 'staff'))).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(context('/api/v1/auth/change-password', 'POST', 'staff'))).rejects.toThrow(ForbiddenException);
  });
});
