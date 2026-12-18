import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'fs';
import { basename, join, resolve } from 'path';
import { createRequire } from 'module';
import { AppDataSource } from '../../src/config/database.config';

const migrationsDirectory = resolve(__dirname, '../../src/migrations');
const { globSync } = createRequire(require.resolve('typeorm'))('glob') as { globSync: (pattern: string) => string[] };
const testFile = /[.-](spec|test)\.[cm]?[jt]sx?$/i;

function findTestFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return findTestFiles(path);
    return testFile.test(entry.name) ? [path] : [];
  });
}

describe('migration discovery', () => {
  it('fails if a spec or test file exists anywhere inside the migrations folder', () => {
    expect(findTestFiles(migrationsDirectory)).toEqual([]);
  });

  it('excludes spec and test files from the TypeORM glob in source and compiled forms', () => {
    const patterns = AppDataSource.options.migrations as string[];
    expect(patterns).toHaveLength(1);
    const actual = globSync(patterns[0]);
    expect(actual.map((file) => basename(file))).toContain('029_seller_order_response.ts');
    expect(actual.map((file) => basename(file))).toContain('031_commission_billing_accrual.ts');
    expect(actual.filter((file) => testFile.test(file))).toEqual([]);
    const directory = mkdtempSync(join(__dirname, 'fixture-'));
    try {
      const real = ['001_real.ts', '002_real.js'];
      const tests = ['029_seller_order_response.spec.ts', '030_example.test.ts', '031_example.spec.js', '032_example.test.js', '033_example.e2e-spec.ts'];
      for (const name of [...real, ...tests]) writeFileSync(join(directory, name), '');
      const matches = globSync(join(directory, basename(patterns[0])));
      expect(matches.map((file) => basename(file)).sort()).toEqual(real);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
