import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive only; legacy rows are initialized by the scheduler, not rewritten by this migration. */
export class SellerOrderResponse0291700000000029 implements MigrationInterface {
  name = 'SellerOrderResponse0291700000000029';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE status_type regtype;
      BEGIN
        SELECT atttypid::regtype INTO status_type
        FROM pg_attribute
        WHERE attrelid = 'orders'::regclass AND attname = 'status' AND NOT attisdropped;
        IF EXISTS (SELECT 1 FROM pg_type WHERE oid = status_type AND typtype = 'e') THEN
          IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = status_type AND enumlabel = 'waiting_for_seller') THEN
            EXECUTE format('ALTER TYPE %s ADD VALUE %L', status_type, 'waiting_for_seller');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumtypid = status_type AND enumlabel = 'rejected') THEN
            EXECUTE format('ALTER TYPE %s ADD VALUE %L', status_type, 'rejected');
          END IF;
        END IF;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD COLUMN IF NOT EXISTS "sellerResponseDeadline" timestamptz,
        ADD COLUMN IF NOT EXISTS "sellerReasonCode" varchar(40),
        ADD COLUMN IF NOT EXISTS "stockReservedAt" timestamptz,
        ADD COLUMN IF NOT EXISTS "stockRestoredAt" timestamptz;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // PostgreSQL cannot remove enum values without replacing the type. Keep the additive
    // columns/values in place for safe rollback; stop/roll back the application first.
    await queryRunner.query('SELECT 1;');
  }
}
