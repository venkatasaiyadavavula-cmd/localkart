import { ProductArchivedStatus0351700000000035 } from '../../src/migrations/035_product_archived_status';

describe('product archived status migration', () => {
  it('only adds an enum label, and only when the status column is an enum', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new ProductArchivedStatus0351700000000035().up({ query } as any);
    const sql = query.mock.calls.map(([statement]) => statement).join('\n');
    expect(sql).toContain("attrelid = 'products'::regclass");
    expect(sql).toContain("typtype = 'e'");
    expect(sql).toContain("enumlabel = 'archived'");
    expect(sql).not.toMatch(/\bDROP\b|\bRENAME\b|ALTER COLUMN|ALTER TABLE|UPDATE/i);
  });

  it('has an explicitly safe no-op rollback', async () => {
    const query = jest.fn().mockResolvedValue(undefined);
    await new ProductArchivedStatus0351700000000035().down({ query } as any);
    expect(query).toHaveBeenCalledWith('SELECT 1;');
  });
});
