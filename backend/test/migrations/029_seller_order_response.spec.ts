import { SellerOrderResponse0291700000000029 } from '../../src/migrations/029_seller_order_response';

describe('seller response migration', () => {
  it('only adds nullable columns and enum values when the status column is an enum', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new SellerOrderResponse0291700000000029().up({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain("enumlabel = 'waiting_for_seller'");
    expect(sql).toContain("enumlabel = 'rejected'");
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "sellerResponseDeadline" timestamptz');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "sellerReasonCode" varchar(40)');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "stockReservedAt" timestamptz');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS "stockRestoredAt" timestamptz');
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN|NOT NULL/i);
  });

  it('has an explicitly safe no-op rollback', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new SellerOrderResponse0291700000000029().down({ query } as any);
    expect(query).toHaveBeenCalledWith('SELECT 1;');
  });
});
