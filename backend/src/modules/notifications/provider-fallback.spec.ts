import { EmailService } from './email.service';
import { SmsService } from './sms.service';
import { NotificationsService } from './notifications.service';

describe('optional notification providers', () => {
  const original = process.env;
  beforeEach(() => { process.env = { ...original }; delete process.env.SMTP_HOST; delete process.env.FAST2SMS_API_KEY; });
  afterEach(() => { process.env = original; jest.restoreAllMocks(); });

  it('does not claim SMS or email delivery when no provider is configured', async () => {
    const fetch = jest.spyOn(global, 'fetch').mockResolvedValue({} as any);
    const sms = new SmsService();
    const email = new EmailService();
    const notifications = new NotificationsService(sms, email, {} as any);
    await expect(notifications.sendLoginOtp('+919876543210', '123456')).resolves.toBe(false);
    await expect(notifications.sendWelcomeEmail('user@example.test', 'User')).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
