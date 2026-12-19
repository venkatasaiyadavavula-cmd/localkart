import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommissionShopSuspension0321700000000032 implements MigrationInterface {
  name = 'CommissionShopSuspension0321700000000032';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "shops" ADD COLUMN "suspensionReason" character varying(32) NULL`);
    await queryRunner.query(`ALTER TABLE "shops" ADD COLUMN "suspendedAt" timestamptz NULL`);
    await queryRunner.query(`CREATE TABLE "shop_suspension_audits" (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "shopId" uuid NOT NULL,
      "adminId" uuid NULL,
      "reason" character varying(32) NOT NULL,
      "action" character varying(16) NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT "PK_shop_suspension_audits_id" PRIMARY KEY ("id")
    )`);
    await queryRunner.query(`CREATE INDEX "IDX_shop_suspension_audits_shop_created" ON "shop_suspension_audits" ("shopId", "createdAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_shop_suspension_audits_shop_created"`);
    await queryRunner.query(`DROP TABLE "shop_suspension_audits"`);
    await queryRunner.query(`ALTER TABLE "shops" DROP COLUMN "suspendedAt"`);
    await queryRunner.query(`ALTER TABLE "shops" DROP COLUMN "suspensionReason"`);
  }
}
