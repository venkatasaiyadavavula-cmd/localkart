jest.mock('bcrypt', () => ({ hash: jest.fn(), compare: jest.fn() }));

import axios from 'axios';
import { ServiceUnavailableException } from '@nestjs/common';
import { WhatsappService } from './whatsapp.service';
import { NotificationsService } from './notifications.service';
import { AuthService } from '../auth/auth.service';

const original = process.env;

describe('WhatsApp resilience (providers are mocked)', () => {
  beforeEach(() => {
    process.env = { ...original, WHATSAPP_ENABLED: 'false' };
    delete process.env.WHATSAPP_TOKEN;
    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.env = original;
  });

  it('does not send when WHATSAPP_ENABLED is not true', async () => {
    const post = jest.spyOn(axios, 'post').mockResolvedValue({ data: {} });
    const service = new WhatsappService();
    await expect(service.sendNewOrderToSeller('+919876543210', 'Shop', 'LK1', 'Rice', 100)).resolves.toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('disabled OTP actions fail clearly without calling a provider', async () => {
    const whatsapp = { sendOtpMessage: jest.fn() };
    const repo = { findOne: jest.fn(), query: jest.fn() };
    const auth = new AuthService(repo as any, {} as any, whatsapp as any, {} as any);
    await expect(auth.sendOtp({ phone: '9876543210' })).rejects.toThrow('WhatsApp verification is unavailable');
    await expect(auth.verifyOtp({ phone: '9876543210', otp: '123456' })).rejects.toThrow('WhatsApp verification is unavailable');
    await expect(auth.resetPassword({ phone: '9876543210', otp: '123456', newPassword: 'unused-value' })).rejects.toThrow('WhatsApp verification is unavailable');
    expect(whatsapp.sendOtpMessage).not.toHaveBeenCalled();
    expect(repo.query).not.toHaveBeenCalled();
  });

  it('does not report success for undefined provider results', async () => {
    process.env.WHATSAPP_ENABLED = 'true';
    const provider = { sendOrderStatusUpdate: jest.fn().mockResolvedValue(undefined) };
    const service = new NotificationsService({} as any, {} as any, provider as any);
    await expect(service.sendOrderStatusWhatsApp('+919876543210', 'Customer', 'LK1', 'confirmed')).resolves.toBe(false);
  });

  it('returns false rather than throwing when the enabled provider fails', async () => {
    process.env.WHATSAPP_ENABLED = 'true';
    process.env.WHATSAPP_TOKEN = 'mock-token';
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'mock-phone';
    const post = jest.spyOn(axios, 'post').mockRejectedValue(new Error('provider unavailable'));
    const service = new WhatsappService();
    await expect(service.sendOrderStatusUpdate('+919876543210', 'Customer', 'LK1', 'confirmed')).resolves.toBe(false);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('notifications wrapper catches synchronous and asynchronous provider failures', async () => {
    process.env.WHATSAPP_ENABLED = 'true';
    const provider = {
      sendOrderPlacedWithScamWarning: jest.fn(() => { throw new Error('provider unavailable'); }),
      sendOrderStatusUpdate: jest.fn().mockRejectedValue(new Error('provider unavailable')),
    };
    const service = new NotificationsService({} as any, {} as any, provider as any);
    await expect(service.sendOrderPlacedWhatsApp('+919876543210', 'Customer', 'LK1', 'Shop', 100, 'cod')).resolves.toBe(false);
    await expect(service.sendOrderStatusWhatsApp('+919876543210', 'Customer', 'LK1', 'confirmed')).resolves.toBe(false);
  });

  it('wrapper does not call a provider when WhatsApp is off', async () => {
    const provider = { sendOrderStatusUpdate: jest.fn().mockResolvedValue(true) };
    const service = new NotificationsService({} as any, {} as any, provider as any);
    await expect(service.sendOrderStatusWhatsApp('+919876543210', 'Customer', 'LK1', 'confirmed')).resolves.toBe(false);
    expect(provider.sendOrderStatusUpdate).not.toHaveBeenCalled();
  });

  it('WhatsApp-dependent login action reports provider failure instead of success', async () => {
    process.env.WHATSAPP_ENABLED = 'true';
    const userRepository = { findOne: jest.fn().mockResolvedValue({ id: 'user' }), query: jest.fn().mockResolvedValue([]) };
    const whatsapp = { sendOtpMessage: jest.fn().mockResolvedValue(false) };
    const auth = new AuthService(userRepository as any, {} as any, whatsapp as any, {} as any);
    await expect(auth.sendOtp({ phone: '9876543210' })).rejects.toThrow(ServiceUnavailableException);
    await expect(auth.sendOtp({ phone: '9876543210' })).rejects.toThrow('Could not send the verification code. Please try again.');
  });
});
