import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCancelledOrders1795960488957 implements MigrationInterface {
  name = 'AddCancelledOrders1795960488957';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cancelled_orders" ("order_id" uuid NOT NULL, "reason" character varying(30) NOT NULL, "cancelled_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_cancelled_orders_reason" CHECK ("reason" IN ('CUSTOMER_REQUEST', 'PAYMENT_FAILED')), CONSTRAINT "pk_cancelled_orders" PRIMARY KEY ("order_id"))`,
    );
    // Written by hand: TypeORM does not notice a changed CHECK. The
    // CANCELLED marker status gave way to cancelled_orders; no row had it.
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "chk_payments_status"`);
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "chk_payments_status" CHECK ("status" IN ('COMPLETED', 'FAILED', 'REFUNDED'))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" DROP CONSTRAINT "chk_payments_status"`);
    await queryRunner.query(
      `ALTER TABLE "payments" ADD CONSTRAINT "chk_payments_status" CHECK ("status" IN ('COMPLETED', 'FAILED', 'REFUNDED', 'CANCELLED'))`,
    );
    await queryRunner.query(`DROP TABLE "cancelled_orders"`);
  }
}
