import { MigrationInterface, QueryRunner } from 'typeorm';

export class ScopeIdempotencyKeyAndParkOutbox1795948307988 implements MigrationInterface {
  name = 'ScopeIdempotencyKeyAndParkOutbox1795948307988';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "outbox_events" ADD "parked_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "outbox_events" ADD "park_reason" character varying(500)`);
    await queryRunner.query(
      `ALTER TABLE "outbox_events" ALTER COLUMN "created_at" SET DEFAULT clock_timestamp()`,
    );
    await queryRunner.query(`ALTER TABLE "orders" DROP CONSTRAINT "uq_orders_idempotency_key"`);
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "uq_orders_customer_idempotency_key" UNIQUE ("customer_id", "idempotency_key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "orders" DROP CONSTRAINT "uq_orders_customer_idempotency_key"`,
    );
    await queryRunner.query(
      `ALTER TABLE "orders" ADD CONSTRAINT "uq_orders_idempotency_key" UNIQUE ("idempotency_key")`,
    );
    await queryRunner.query(
      `ALTER TABLE "outbox_events" ALTER COLUMN "created_at" SET DEFAULT now()`,
    );
    await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "park_reason"`);
    await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "parked_at"`);
  }
}
