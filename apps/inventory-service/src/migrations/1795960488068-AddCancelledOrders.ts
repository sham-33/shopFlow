import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCancelledOrders1795960488068 implements MigrationInterface {
  name = 'AddCancelledOrders1795960488068';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "cancelled_orders" ("order_id" uuid NOT NULL, "reason" character varying(30) NOT NULL, "cancelled_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_cancelled_orders_reason" CHECK ("reason" IN ('CUSTOMER_REQUEST', 'PAYMENT_FAILED')), CONSTRAINT "pk_cancelled_orders" PRIMARY KEY ("order_id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "cancelled_orders"`);
  }
}
