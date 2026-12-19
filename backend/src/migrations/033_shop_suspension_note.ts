import { MigrationInterface, QueryRunner } from 'typeorm';

export class ShopSuspensionNote0331700000000033 implements MigrationInterface {
  name = 'ShopSuspensionNote0331700000000033';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "shops" ADD COLUMN "suspensionNote" character varying(240) NULL`);
    await queryRunner.query(`ALTER TABLE "shop_suspension_audits" ADD COLUMN "note" character varying(240) NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "shop_suspension_audits" DROP COLUMN "note"`);
    await queryRunner.query(`ALTER TABLE "shops" DROP COLUMN "suspensionNote"`);
  }
}
