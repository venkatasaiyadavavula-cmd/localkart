import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive password-reset state and a durable, password-free audit trail. */
export class AdminPasswordReset0301700000000030 implements MigrationInterface {
  name = 'AdminPasswordReset0301700000000030';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean,
        ADD COLUMN IF NOT EXISTS "sessionVersion" integer;
    `);
    await queryRunner.query(`
      ALTER TABLE "staff_members"
        ADD COLUMN IF NOT EXISTS "mustChangePassword" boolean,
        ADD COLUMN IF NOT EXISTS "sessionVersion" integer;
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "admin_password_reset_audit" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "adminId" uuid NOT NULL,
        "targetUserId" uuid NOT NULL,
        "targetRole" varchar(20) NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_admin_password_reset_audit" PRIMARY KEY ("id")
      );
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_admin_password_reset_audit_target"
        ON "admin_password_reset_audit" ("targetUserId", "createdAt");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Retain audit history and nullable state on rollback; never drop production data.
    await queryRunner.query('SELECT 1;');
  }
}
