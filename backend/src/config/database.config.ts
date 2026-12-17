import { registerAs } from '@nestjs/config';
import { join } from 'path';

export default registerAs('database', () => ({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'localkart',
}));

// For TypeORM CLI migrations (separate export)
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config();

export const AppDataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  database: process.env.DB_NAME || 'localkart',
  entities: [join(__dirname, '../core/entities/*.entity.{ts,js}')],
  // TypeORM imports every match; never include Jest specs/tests (source or compiled).
  migrations: [join(__dirname, '../migrations/!(*.spec|*.test|*-spec|*-test).{ts,js}')],
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
});
