import { OrdersService } from './orders.service';
import { SavedAddress } from '../../core/entities/saved-address.entity';

describe('order saved-address reuse', () => {
  const customerId = 'customer-1';
  let service: OrdersService;
  let rows: SavedAddress[];
  let manager: any;
  let lockTail: Promise<void>;
  let releaseLock: (() => void) | undefined;

  beforeEach(() => {
    service = Object.create(OrdersService.prototype);
    rows = [];
    lockTail = Promise.resolve();
    releaseLock = undefined;
    manager = {
      query: async () => {
        const previous = lockTail;
        let release!: () => void;
        lockTail = new Promise<void>((resolve) => { release = resolve; });
        await previous;
        releaseLock = release;
      },
      getRepository: () => ({

        find: jest.fn(async () => rows),
        create: jest.fn((value) => value),
        save: jest.fn(async (value) => {
          const saved = { id: `address-${rows.length + 1}`, ...value } as SavedAddress;
          rows.push(saved);
          releaseLock?.();
          releaseLock = undefined;
          return saved;
        }),
      }),
    };
  });

  const shipping = (overrides = {}) => ({
    name: '  A Person ', phone: '+919876543210', address: '12 Main Road, Kadapa, Andhra Pradesh, 516001',
    city: 'Kadapa', state: 'Andhra Pradesh', pincode: '516001', latitude: 14.49, longitude: 78.84,
    ...overrides,
  });

  it('saves once, reuses the same normalized address, and keeps text stable', async () => {
    const first = await (service as any).saveOrReuseAddress(manager, customerId, shipping(), 'home');
    const second = await (service as any).saveOrReuseAddress(manager, customerId, shipping({
      name: 'a  person', address: '12 Main Road, kadapa, Andhra Pradesh, 516001, Kadapa, Andhra Pradesh, 516001',
    }), 'home');

    expect(rows).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(first.fullAddress).toBe('12 Main Road, Kadapa, Andhra Pradesh, 516001');
  });

  it('serializes concurrent saves for the same customer', async () => {
    const [first, second] = await Promise.all([
      (service as any).saveOrReuseAddress(manager, customerId, shipping(), 'home'),
      (service as any).saveOrReuseAddress(manager, customerId, shipping(), 'home'),
    ]);
    expect(first.id).toBe(second.id);
    expect(rows).toHaveLength(1);
  });

  it('stores a changed address and reuses addresses within five meters', async () => {
    const first = await (service as any).saveOrReuseAddress(manager, customerId, shipping(), 'home');
    const changed = await (service as any).saveOrReuseAddress(manager, customerId, shipping({
      address: '99 Other Road', latitude: 14.5, longitude: 78.85,
    }), 'home');
    expect(changed.id).not.toBe(first.id);
    expect(rows).toHaveLength(2);

    const nearby = await (service as any).saveOrReuseAddress(manager, customerId, shipping({
      latitude: 14.490001, longitude: 78.84,
    }), 'home');
    expect(nearby.id).toBe(first.id);
    expect(rows).toHaveLength(2);
  });

  it('normalizes the order snapshot so city, state, and pincode occur once', () => {
    const address = (service as any).canonicalAddressText(shipping());
    expect(address).toBe('12 Main Road, Kadapa, Andhra Pradesh, 516001');
    expect((service as any).canonicalAddressText({ ...shipping(), address })).toBe(address);
  });
});
