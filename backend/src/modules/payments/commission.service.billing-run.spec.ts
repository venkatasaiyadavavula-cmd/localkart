import { FindOperator } from 'typeorm';
import { CommissionController } from './commission.controller';
import { CommissionService } from './commission.service';
import { AdCampaignCharge } from '../../core/entities/ad-campaign-charge.entity';
import { CommissionBill, CommissionBillStatus } from '../../core/entities/commission-bill.entity';
import { Order, OrderStatus, PaymentStatus } from '../../core/entities/order.entity';
import { Shop, ShopStatus } from '../../core/entities/shop.entity';
import { VideoUploadCharge } from '../../core/entities/video-upload-charge.entity';

jest.mock('../../config/razorpay.config', () => ({
  __esModule: true,
  default: { orders: { create: jest.fn() } },
}));

type Row = Record<string, any>;

// ── A small in-memory database that understands the find operators the service uses ──

function fits(value: any, condition: any): boolean {
  if (!(condition instanceof FindOperator)) return value === condition;
  const expected: any = condition.value;
  switch (condition.type) {
    case 'isNull': return value == null;
    case 'not': return value != null && value !== expected;
    case 'in': return expected.includes(value);
    case 'between': return value != null && value >= expected[0] && value <= expected[1];
    case 'lessThan': return value != null && value < expected;
    case 'lessThanOrEqual': return value != null && value <= expected;
    default: throw new Error(`Fake database does not support ${condition.type}`);
  }
}

const matches = (row: Row, where: Row | Row[] = {}) =>
  (Array.isArray(where) ? where : [where]).some((clause) =>
    Object.entries(clause).every(([key, condition]) => fits(row[key], condition)));

function table(name: string, rows: Row[], shops: Row[]) {
  let created = 0;
  const select = ({ where, order, relations }: Row = {}) => {
    const found = rows.filter((row) => matches(row, where));
    for (const [key, direction] of Object.entries(order ?? {})) {
      found.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0) * (direction === 'DESC' ? -1 : 1));
    }
    return found.map((row) => ({
      ...row,
      ...(relations?.includes('shop') ? { shop: { ...shops.find((shop) => shop.id === row.shopId) } } : {}),
    }));
  };
  return {
    rows,
    find: async (options?: Row) => select(options),
    findOne: async (options: Row) => select(options)[0] ?? null,
    findAndCount: async (options: Row) => [select(options), select(options).length],
    count: async (options: Row) => select(options).length,
    create: (data: Row) => ({ ...data }),
    save: async ({ shop: _relation, ...data }: Row) => {
      let row = rows.find((existing) => existing.id === data.id);
      if (row) Object.assign(row, data, { updatedAt: new Date() });
      else {
        row = { id: `${name}-${++created}`, createdAt: new Date(), updatedAt: new Date(), ...data };
        rows.push(row);
      }
      return { ...row };
    },
    update: async (criteria: Row, patch: Row) => {
      const found = rows.filter((row) => matches(row, criteria));
      found.forEach((row) => Object.assign(row, patch, { updatedAt: new Date() }));
      return { affected: found.length };
    },
  };
}

function database(seed: { orders?: Row[]; bills?: Row[]; shopIds?: string[] } = {}) {
  const shops: Row[] = (seed.shopIds ?? ['shop-1']).map((id) => ({ id, name: id, status: ShopStatus.APPROVED }));
  const orders = seed.orders ?? [];
  const bills = seed.bills ?? [];
  const repos = {
    shop: table('shop', shops, shops),
    order: table('order', orders, shops),
    bill: table('bill', bills, shops),
    video: table('video', [], shops),
    ad: table('ad', [], shops),
  };
  const byEntity = new Map<unknown, any>([
    [Shop, repos.shop], [Order, repos.order], [CommissionBill, repos.bill],
    [VideoUploadCharge, repos.video], [AdCampaignCharge, repos.ad],
  ]);
  const manager = { query: jest.fn(async () => undefined), getRepository: (entity: unknown) => byEntity.get(entity) };

  // Transactions run one at a time (as the shop row lock makes them do) and roll back on error.
  let queue: Promise<unknown> = Promise.resolve();
  const dataSource = {
    transaction: (work: (m: typeof manager) => Promise<unknown>) => {
      const result = queue.then(async () => {
        const tables = Object.values(repos).map((repo) => repo.rows);
        const before = tables.map((rows) => rows.map((row) => ({ ...row })));
        try {
          return await work(manager);
        } catch (error) {
          tables.forEach((rows, i) => rows.splice(0, rows.length, ...before[i]));
          throw error;
        }
      });
      queue = result.catch(() => undefined);
      return result;
    },
  };

  const service = new CommissionService(
    repos.bill as any, repos.order as any, repos.shop as any, dataSource as any, {} as any,
  );
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  (service as any).logger = logger;

  return {
    service,
    controller: new CommissionController(service, {} as any),
    repos,
    logger,
    shops,
    orders,
    bills,
    /** Bills created by the code under test, oldest first. */
    newBills: () => bills
      .filter((bill) => bill.id !== 'old-bill')
      .map((bill) => ({
        shopId: bill.shopId,
        billDate: bill.billDate,
        weekStartDate: bill.weekStartDate,
        orderCount: bill.orderCount,
        commissionAmount: Number(bill.commissionAmount),
        fineAmount: Number(bill.fineAmount),
        daysOverdue: bill.daysOverdue,
        status: bill.status,
      })),
    /** Ids of the orders recorded on a bill; `'new'` means the only bill the code created. */
    ordersOn: (billId: string) => {
      const id = billId === 'new' ? bills.filter((bill) => bill.id !== 'old-bill')[0]?.id : billId;
      return orders.filter((order) => id && order.billedInCommissionBillId === id).map((order) => order.id).sort();
    },
  };
}

// Times below are India time.
const ist = (local: string) => new Date(`${local}+05:30`);
const setClock = (local: string) => jest.setSystemTime(ist(local));

const delivered = (id: string, at: string, extra: Row = {}): Row => ({
  id,
  shopId: 'shop-1',
  status: OrderStatus.DELIVERED,
  paymentStatus: PaymentStatus.PAID,
  billedInCommissionBillId: null,
  totalAmount: '100.00', // Postgres returns decimals as strings
  commissionAmount: '12.00',
  deliveredAt: ist(at),
  updatedAt: ist(at),
  ...extra,
});

/** A Sat 5 – Fri 11 Dec bill from the old code: totals only, no record of which orders it charged. */
const oldBill = (orderCount: number, createdAt: string, extra: Row = {}): Row => ({
  id: 'old-bill',
  shopId: 'shop-1',
  billDate: '2026-12-11',
  weekStartDate: '2026-12-05',
  orderCount,
  totalOrderValue: (100 * orderCount).toFixed(2),
  commissionAmount: (12 * orderCount).toFixed(2),
  videoUploadFees: '0.00',
  adCampaignFees: '0.00',
  fineAmount: '0.00',
  daysOverdue: 0,
  status: CommissionBillStatus.PAID,
  createdAt: ist(createdAt),
  ...extra,
});

/** Production on 22 Dec: two orders delivered on 17 Dec, two on 18 Dec, no bills. */
const productionOrders = () => [
  delivered('17-dec-a', '2026-12-17T11:00:00'),
  delivered('17-dec-b', '2026-12-17T19:00:00'),
  delivered('18-dec-a', '2026-12-18T11:00:00'),
  delivered('18-dec-b', '2026-12-18T21:00:00'),
];

const onlyBill = (billDate: string, orderCount: number, extra: Row = {}) => expect.objectContaining({
  billDate, orderCount, commissionAmount: 12 * orderCount, fineAmount: 0, daysOverdue: 0,
  status: CommissionBillStatus.PENDING, ...extra,
});

describe('Friday commission run', () => {
  beforeEach(() => jest.useFakeTimers({ now: ist('2026-12-25T00:00:00') }));
  afterEach(() => jest.useRealTimers());

  it('(a) bills deliveries since 18 Dec on one bill dated 25 Dec', async () => {
    const db = database({ orders: [
      delivered('first-instant', '2026-12-18T00:00:00.000'),
      delivered('last-instant', '2026-12-24T23:59:59.999'),
      delivered('next-week', '2026-12-25T00:00:00.000'),
    ] });

    await db.service.generateWeeklyBills();

    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 2, { weekStartDate: '2026-12-18' })]);
    expect(db.ordersOn('new')).toEqual(['first-instant', 'last-instant']);
  });

  it('(b) carries a 12–17 Dec delivery onto the 25 Dec bill instead of back-dating a bill', async () => {
    const db = database({ orders: [
      delivered('15-dec', '2026-12-15T12:00:00'),
      delivered('22-dec', '2026-12-22T12:00:00'),
    ] });

    await db.service.generateWeeklyBills();
    setClock('2026-12-25T00:05:00');
    await db.service.applyDailyFines();

    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 2)]);
    expect(db.ordersOn('new')).toEqual(['15-dec', '22-dec']);
  });

  it('(c) carries a delivery made after the old 10 pm bill run', async () => {
    const db = database({
      orders: [delivered('8-dec', '2026-12-08T12:00:00'), delivered('11-dec-11pm', '2026-12-11T23:00:00')],
      bills: [oldBill(1, '2026-12-11T22:00:00')],
    });

    await db.service.generateWeeklyBills();

    expect(db.ordersOn('old-bill')).toEqual(['8-dec']);
    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 1)]);
    expect(db.ordersOn('new')).toEqual(['11-dec-11pm']);
    expect(db.logger.warn).not.toHaveBeenCalled();
  });

  it('(d) does not re-bill orders that a later run added to an old unpaid bill', async () => {
    // Created by hand on Tue 8 Dec with one order, then rewritten by the Friday 10 pm run to hold three.
    const db = database({
      orders: [
        delivered('7-dec', '2026-12-07T12:00:00'),
        delivered('9-dec', '2026-12-09T12:00:00'),
        delivered('10-dec', '2026-12-10T12:00:00'),
        delivered('11-dec-11pm', '2026-12-11T23:00:00'),
      ],
      bills: [oldBill(3, '2026-12-08T10:00:00', { status: CommissionBillStatus.OVERDUE })],
    });

    await db.service.generateWeeklyBills();

    expect(db.ordersOn('old-bill')).toEqual(['10-dec', '7-dec', '9-dec']);
    expect(db.ordersOn('new')).toEqual(['11-dec-11pm']);
    expect(db.logger.warn).not.toHaveBeenCalled();
  });

  it('(d) counts an order returned after the old bill was made', async () => {
    const db = database({
      orders: [
        delivered('returned-later', '2026-12-07T12:00:00', {
          status: OrderStatus.RETURNED, paymentStatus: PaymentStatus.REFUNDED, updatedAt: ist('2026-12-14T10:00:00'),
        }),
        delivered('9-dec', '2026-12-09T12:00:00'),
        delivered('11-dec-11pm', '2026-12-11T23:00:00'),
      ],
      bills: [oldBill(2, '2026-12-11T22:00:00')],
    });

    await db.service.generateWeeklyBills();

    expect(db.ordersOn('old-bill')).toEqual(['9-dec', 'returned-later']);
    expect(db.ordersOn('new')).toEqual(['11-dec-11pm']);
  });

  it('(d) does not count an order that was already returned when the old bill was made', async () => {
    const db = database({
      orders: [
        delivered('returned-first', '2026-12-07T12:00:00', {
          status: OrderStatus.RETURNED, paymentStatus: PaymentStatus.REFUNDED, updatedAt: ist('2026-12-08T10:00:00'),
        }),
        delivered('9-dec', '2026-12-09T12:00:00'),
      ],
      bills: [oldBill(1, '2026-12-11T22:00:00')],
    });

    await db.service.generateWeeklyBills();

    expect(db.ordersOn('old-bill')).toEqual(['9-dec']);
    expect(db.newBills()).toEqual([]);
  });

  it('(d) logs a bill that does not match, carries later orders, and blocks no one', async () => {
    const db = database({
      orders: [delivered('8-dec', '2026-12-08T12:00:00'), delivered('11-dec-11pm', '2026-12-11T23:00:00')],
      bills: [oldBill(2, '2026-12-11T22:00:00', { commissionAmount: '30.00' })],
    });

    await db.service.generateWeeklyBills();
    setClock('2026-12-26T00:00:00');
    await db.service.enforceCommissionSuspensions();

    expect(db.ordersOn('old-bill')).toEqual(['8-dec']);
    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 1)]);
    expect(db.ordersOn('new')).toEqual(['11-dec-11pm']);
    expect(db.shops[0].status).toBe(ShopStatus.APPROVED);
    expect(db.logger.error).not.toHaveBeenCalled();
    expect(db.logger.warn).toHaveBeenCalledTimes(1);
    const message = db.logger.warn.mock.calls[0][0];
    expect(message).toContain('shop=shop-1 bill=old-bill');
    expect(message).toContain('Expected 2 orders, commission 30.00, order value 200.00');
    expect(message).toContain('Actual first 2 of 2 orders: commission 24, order value 200');
  });

  it('(e) never bills refunded or cancelled orders', async () => {
    const db = database({ orders: [
      delivered('refunded-old', '2026-12-16T12:00:00', { paymentStatus: PaymentStatus.REFUNDED }),
      delivered('refunded-new', '2026-12-22T12:00:00', { paymentStatus: PaymentStatus.REFUNDED }),
      delivered('cancelled', '2026-12-22T13:00:00', { status: OrderStatus.CANCELLED, deliveredAt: null }),
      delivered('normal', '2026-12-23T12:00:00'),
    ] });

    await db.service.generateWeeklyBills();
    setClock('2027-01-01T00:00:00');
    await db.service.generateWeeklyBills();

    expect(db.newBills()).toEqual([expect.objectContaining({ orderCount: 1, commissionAmount: 12 })]);
    expect(db.ordersOn('new')).toEqual(['normal']);
  });

  it('(f) makes one bill however often the job runs, including two runs at once', async () => {
    const db = database({ orders: productionOrders() });

    await Promise.all([db.service.generateWeeklyBills(), db.service.generateWeeklyBills()]);
    setClock('2026-12-25T10:00:00');
    const response = await db.controller.generateToday();
    setClock('2027-01-01T00:00:00');
    await db.service.generateWeeklyBills();

    expect(response).toEqual(expect.objectContaining({ success: true }));
    expect(db.newBills()).toEqual([expect.objectContaining({ billDate: '2026-12-25', orderCount: 4, commissionAmount: 48 })]);
  });

  it('(f) finishes a run that failed part way, without duplicates', async () => {
    const db = database({
      shopIds: ['shop-1', 'shop-2'],
      orders: [delivered('one', '2026-12-22T12:00:00'), delivered('two', '2026-12-22T12:00:00', { shopId: 'shop-2' })],
    });
    const update = db.repos.order.update;
    let failed = false;
    db.repos.order.update = async (criteria: Row, patch: Row) => {
      if (!failed && db.bills.length === 2) {
        failed = true;
        throw new Error('connection lost'); // shop-2's bill row exists at this point and must roll back
      }
      return update(criteria, patch);
    };

    await db.service.generateWeeklyBills();
    expect(db.newBills().map((bill) => bill.shopId)).toEqual(['shop-1']);
    expect(db.logger.error).toHaveBeenCalledWith(expect.stringContaining('connection lost'));

    setClock('2026-12-25T09:00:00');
    await db.service.generateWeeklyBills();

    expect(db.newBills().map((bill) => [bill.shopId, bill.orderCount])).toEqual([['shop-1', 1], ['shop-2', 1]]);
  });

  it('(g) creates nothing and says why when the admin presses Generate on a Saturday', async () => {
    const db = database({ orders: productionOrders(), bills: [oldBill(0, '2026-12-11T22:00:00')] });
    setClock('2026-12-26T10:00:00');

    const response = await db.controller.generateToday();

    expect(response).toEqual({
      success: false,
      message: 'No bills were created. Commission bills are only generated on Fridays (IST). Unbilled deliveries will be billed on Friday 1 Jan 2027.',
    });
    expect(db.newBills()).toEqual([]);
    expect(db.orders.every((order) => order.billedInCommissionBillId === null)).toBe(true);
  });

  it('(h) production data: one Rs 48 bill dated 25 Dec, no fine that day, Rs 25 on 26 Dec', async () => {
    const db = database({ orders: productionOrders() });
    const sellerSees = async () => (await db.service.getShopBills('shop-1')).bills
      .map((bill) => [bill.billDate, bill.totalDue, bill.daysOverdue, bill.status]);

    await db.service.generateWeeklyBills();

    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 4, { weekStartDate: '2026-12-18' })]);
    expect(db.ordersOn('new')).toEqual(['17-dec-a', '17-dec-b', '18-dec-a', '18-dec-b']);

    for (const time of ['2026-12-25T00:05:00', '2026-12-25T23:59:59.999']) {
      setClock(time);
      await db.service.applyDailyFines();
      expect(db.newBills()).toEqual([onlyBill('2026-12-25', 4)]);
      expect(await sellerSees()).toEqual([['2026-12-25', 48, 0, CommissionBillStatus.PENDING]]);
    }

    setClock('2026-12-26T00:05:00');
    await db.service.applyDailyFines();

    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 4, {
      fineAmount: 25, daysOverdue: 1, status: CommissionBillStatus.OVERDUE,
    })]);
    expect(await sellerSees()).toEqual([['2026-12-25', 73, 1, CommissionBillStatus.OVERDUE]]);
  });

  const days = Array.from({ length: 18 }, (_, i) => 14 + i); // 14 … 31 December 2026

  it.each(days)('(h) on %i Dec the job and the button create a bill only on a Friday, never overdue', async (day) => {
    const db = database({ orders: productionOrders() });

    setClock(`2026-12-${day}T00:00:00`);
    await db.service.generateWeeklyBills();
    setClock(`2026-12-${day}T00:05:00`);
    await db.service.applyDailyFines();
    setClock(`2026-12-${day}T23:59:59.999`);
    const response = await db.controller.generateToday();

    // 18 and 25 Dec are the Fridays. On the 18th only the two 17 Dec orders are inside the window.
    const expected = day === 18 ? [onlyBill('2026-12-18', 2)] : day === 25 ? [onlyBill('2026-12-25', 4)] : [];
    expect(db.newBills()).toEqual(expected);
    expect(response.success).toBe(day === 18 || day === 25);
  });

  it.each(days.filter((day) => day > 25))('(h) on %i Dec the 25 Dec bill has gained Rs 25 a day and stays the only one', async (day) => {
    const db = database({ orders: productionOrders() });
    await db.service.generateWeeklyBills();

    setClock(`2026-12-${day}T00:05:00`);
    await db.service.applyDailyFines();
    await db.controller.generateToday();

    expect(db.newBills()).toEqual([onlyBill('2026-12-25', 4, {
      fineAmount: 25 * (day - 25), daysOverdue: day - 25, status: CommissionBillStatus.OVERDUE,
    })]);
  });
});
