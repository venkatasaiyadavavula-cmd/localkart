import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive order-to-commission-bill membership for idempotent generation and cut-over reconciliation. */
export class CommissionBillingAccrual0311700000000031 implements MigrationInterface {
  name = 'CommissionBillingAccrual0311700000000031';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "orders"
        ADD COLUMN IF NOT EXISTS "billedInCommissionBillId" uuid;
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_orders_commission_unbilled_shop_delivered"
        ON "orders" ("shopId", "deliveredAt")
        WHERE "billedInCommissionBillId" IS NULL;
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_orders_commission_unbilled_shop_delivered";`);
    await queryRunner.query(`ALTER TABLE "orders" DROP COLUMN IF EXISTS "billedInCommissionBillId";`);
  }
}
