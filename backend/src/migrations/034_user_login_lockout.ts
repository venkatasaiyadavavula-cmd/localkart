import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserLoginLockout0341700000000034 implements MigrationInterface {
  name = 'UserLoginLockout0341700000000034';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN "failedLoginAttempts" integer NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN "loginLockedUntil" timestamptz NULL`);
    await queryRunner.query(`ALTER TABLE "staff_members" ADD COLUMN "failedLoginAttempts" integer NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "staff_members" ADD COLUMN "loginLockedUntil" timestamptz NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "staff_members" DROP COLUMN "loginLockedUntil"`);
    await queryRunner.query(`ALTER TABLE "staff_members" DROP COLUMN "failedLoginAttempts"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "loginLockedUntil"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "failedLoginAttempts"`);
  }
}
