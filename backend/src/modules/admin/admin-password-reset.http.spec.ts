import { ForbiddenException, INestApplication, ValidationPipe } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { ModerationService } from './moderation.service';
import { CommissionService } from './commission.service';
import { FraudDetectionService } from './fraud-detection.service';
import { AdCampaignService } from '../seller/ad-campaign.service';
import { AdminPasswordResetService } from './admin-password-reset.service';
import { JwtAuthGuard } from '../../core/guards/jwt-auth.guard';
import { AppThrottlerGuard } from '../../core/guards/throttler.guard';

const adminId = '00000000-0000-4000-8000-000000000001';
const targetId = '00000000-0000-4000-8000-000000000002';
const adminTarget = '00000000-0000-4000-8000-000000000003';

describe('admin password reset HTTP policy (providers mocked)', () => {
  let app: INestApplication;
  const reset = jest.fn(async (_admin, id) => {
    if (id === adminTarget) throw new ForbiddenException('Administrator passwords cannot be reset here');
    return { temporaryPassword: 'mocked-response' };
  });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60000, limit: 120 }, { name: 'auth', ttl: 60000, limit: 10 }, { name: 'read', ttl: 60000, limit: 300 }])],
      controllers: [AdminController],
      providers: [
        { provide: APP_GUARD, useClass: AppThrottlerGuard },
        { provide: AdminService, useValue: {} }, { provide: ModerationService, useValue: {} },
        { provide: CommissionService, useValue: {} }, { provide: FraudDetectionService, useValue: {} },
        { provide: AdCampaignService, useValue: {} }, { provide: AdminPasswordResetService, useValue: { resetPassword: reset } },
      ],
    }).overrideGuard(JwtAuthGuard).useValue({ canActivate: (context: any) => {
      const req = context.switchToHttp().getRequest();
      const role = req.headers['x-test-role'];
      if (role) req.user = { id: adminId, role };
      return true;
    } }).compile();
    app = module.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });

  afterAll(async () => { await app.close(); });
  beforeEach(() => reset.mockClear());

  it('rejects non-admin callers and admin targets', async () => {
    await request(app.getHttpServer()).post(`/api/v1/admin/users/${targetId}/reset-password`).set('X-Test-Role', 'seller').set('X-Forwarded-For', '10.0.0.1').send({ role: 'customer' }).expect(403);
    expect(reset).not.toHaveBeenCalled();
    await request(app.getHttpServer()).post(`/api/v1/admin/users/${adminTarget}/reset-password`).set('X-Test-Role', 'admin').set('X-Forwarded-For', '10.0.0.2').send({ role: 'admin' }).expect(403);
  });

  it('allows admin resets and marks the response no-store', async () => {
    const response = await request(app.getHttpServer()).post(`/api/v1/admin/users/${targetId}/reset-password`).set('X-Test-Role', 'admin').set('X-Forwarded-For', '10.0.0.3').send({ role: 'customer' }).expect(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({ temporaryPassword: 'mocked-response' });
    expect(reset).toHaveBeenCalledWith({ id: adminId, role: 'admin' }, targetId, 'customer');
  });

  it('rate limits admin resets to five requests per minute', async () => {
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer()).post(`/api/v1/admin/users/${targetId}/reset-password`).set('X-Test-Role', 'admin').set('X-Forwarded-For', '10.0.0.4').send({ role: 'customer' }).expect(200);
    }
    await request(app.getHttpServer()).post(`/api/v1/admin/users/${targetId}/reset-password`).set('X-Test-Role', 'admin').set('X-Forwarded-For', '10.0.0.4').send({ role: 'customer' }).expect(429);
  });
});
