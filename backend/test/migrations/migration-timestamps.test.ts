import * as fs from 'fs';
import * as path from 'path';

jest.mock('bcrypt', () => ({ hash: jest.fn() }));

describe('migration class timestamp naming', () => {
  const migrationsDir = path.resolve(__dirname, '../../src/migrations');

  it('requires every migration class to have a unique, increasing 13-digit suffix and no tests in the migration folder', () => {
    const findTestFiles = (directory: string): string[] => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return findTestFiles(entryPath);
      return /\.(spec|test)\.[cm]?[jt]sx?$/.test(entry.name) ? [entryPath] : [];
    });
    expect(findTestFiles(migrationsDir)).toEqual([]);
    const entries = fs.readdirSync(migrationsDir, { withFileTypes: true });

    const migrationFiles = entries
      .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
      .map((entry) => entry.name)
      .sort((a, b) => Number(a.slice(0, 3)) - Number(b.slice(0, 3)));
    const records: Array<{ file: string; className: string; timestamp: number }> = [];

    for (const file of migrationFiles) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const module = require(path.join(migrationsDir, file));
      const classes = Object.entries(module).filter(([, exported]) =>
        typeof exported === 'function' && exported.prototype &&
        typeof exported.prototype.up === 'function' && typeof exported.prototype.down === 'function',
      );
      expect(classes.length).toBe(1);
      for (const [className] of classes) {
        const match = className.match(/(\d{13})$/);
        expect(match).not.toBeNull();
        records.push({ file, className, timestamp: Number(match![1]) });
      }
    }

    const timestamps = records.map((record) => record.timestamp);
    expect(new Set(timestamps).size).toBe(timestamps.length);
    for (let index = 1; index < records.length; index += 1) {
      expect(records[index].timestamp).toBeGreaterThan(records[index - 1].timestamp);
    }
  });
});
