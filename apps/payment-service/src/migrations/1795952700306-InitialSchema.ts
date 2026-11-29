import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1795952700306 implements MigrationInterface {
  name = 'InitialSchema1795952700306';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "processed_events" ("event_id" uuid NOT NULL, "consumer_name" character varying(100) NOT NULL, "processed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "pk_processed_events" PRIMARY KEY ("event_id", "consumer_name"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "outbox_events" ("id" uuid NOT NULL, "topic" character varying(100) NOT NULL, "message_key" character varying(100) NOT NULL, "event_type" character varying(100) NOT NULL, "payload" jsonb NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(), "published_at" TIMESTAMP WITH TIME ZONE, "attempts" integer NOT NULL DEFAULT '0', "parked_at" TIMESTAMP WITH TIME ZONE, "park_reason" character varying(500), CONSTRAINT "pk_outbox_events" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_outbox_events_unpublished" ON "outbox_events"  ("created_at") WHERE "published_at" IS NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "payments" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "order_id" uuid NOT NULL, "customer_id" uuid NOT NULL, "amount" numeric(12,2) NOT NULL, "currency" character(3) NOT NULL, "method" character varying(10) NOT NULL, "status" character varying(20) NOT NULL, "failure_reason" character varying(64), "invoice_path" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_payments_order_id" UNIQUE ("order_id"), CONSTRAINT "chk_payments_failure_reason" CHECK (("status" = 'FAILED') = ("failure_reason" IS NOT NULL)), CONSTRAINT "chk_payments_status" CHECK ("status" IN ('COMPLETED', 'FAILED', 'REFUNDED', 'CANCELLED')), CONSTRAINT "chk_payments_method" CHECK ("method" IN ('WALLET', 'CARD', 'UPI')), CONSTRAINT "chk_payments_amount_not_negative" CHECK ("amount" >= 0), CONSTRAINT "pk_payments" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "wallets" ("customer_id" uuid NOT NULL, "balance" numeric(12,2) NOT NULL, "version" integer NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_wallets_balance_not_negative" CHECK ("balance" >= 0), CONSTRAINT "pk_wallets" PRIMARY KEY ("customer_id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "wallets"`);
    await queryRunner.query(`DROP TABLE "payments"`);
    await queryRunner.query(`DROP INDEX "public"."idx_outbox_events_unpublished"`);
    await queryRunner.query(`DROP TABLE "outbox_events"`);
    await queryRunner.query(`DROP TABLE "processed_events"`);
  }
}
