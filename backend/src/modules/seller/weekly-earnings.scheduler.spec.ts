import { Logger } from '@nestjs/common';
import { WeeklyEarningsScheduler } from './weekly-earnings.scheduler';

describe('weekly earnings WhatsApp reporting', () => {
  it('uses the same Friday billing window and deliveredAt basis', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2025-07-18T00:00:00+05:30'));
    try {
      const orderRepo = { find: jest.fn().mockResolvedValue([]) };
      const shopRepo = { find: jest.fn().mockResolvedValue([{ id: 'shop', name: 'Shop', contactPhone: '+919876543210' }]) };
      const scheduler = new WeeklyEarningsScheduler(orderRepo as any, shopRepo as any, {} as any, {} as any);
      await scheduler.sendWeeklyEarnings();
      const filter = orderRepo.find.mock.calls[0][0].where;
      expect(filter.deliveredAt._value).toEqual([
        new Date('2025-07-11T00:00:00+05:30'),
        new Date('2025-07-17T23:59:59.999+05:30'),
      ]);
      expect(filter.createdAt).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not claim messages were sent when the provider returns false', async () => {
    const orderRepo = { find: jest.fn().mockResolvedValue([{ totalAmount: 100, commissionAmount: 10 }]) };
    const shopRepo = { find: jest.fn().mockResolvedValue([{ id: 'shop', name: 'Shop', contactPhone: '+919876543210' }]) };
    const whatsapp = { sendWeeklyEarningsSummary: jest.fn().mockResolvedValue(false) };
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const scheduler = new WeeklyEarningsScheduler(orderRepo as any, shopRepo as any, {} as any, whatsapp as any);
    await scheduler.sendWeeklyEarnings();
    expect(log).toHaveBeenCalledWith('Weekly earnings notifications: 0 sent, 1 not sent');
    expect(log).not.toHaveBeenCalledWith(expect.stringContaining('sent to'));
    log.mockRestore();
  });
});
