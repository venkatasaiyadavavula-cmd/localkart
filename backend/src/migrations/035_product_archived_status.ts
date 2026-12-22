import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `archived` product status. `products.status` is a varchar in 001, which needs
 * no change. A schema synced from the entity has a Postgres enum instead, and that needs
 * the new label before the application can write it or filter on it.
 */
export class ProductArchivedStatus0351700000000035 implements MigrationInterface {
  name = 'ProductArchivedStatus0351700000000035';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE status_type regtype;
      BEGIN
        SELECT atttypid::regtype INTO status_type
        FROM pg_attribute
        WHERE attrelid = 'products'::regclass AND attname = 'status' AND NOT attisdropped;
        IF EXISTS (SELECT 1 FROM pg_type WHERE oid = status_type AND typtype = 'e') THEN
          IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = status_type AND enumlabel = 'archived') THEN
            EXECUTE format('ALTER TYPE %s ADD VALUE %L', status_type, 'archived');
          END IF;
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL cannot remove an enum value without replacing the type; keep it.
    await queryRunner.query('SELECT 1;');
  }
}
