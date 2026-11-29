import { MigrationInterface, QueryRunner } from 'typeorm';

export class ParkOutboxEvents1795948308838 implements MigrationInterface {
  name = 'ParkOutboxEvents1795948308838';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "outbox_events" ADD "parked_at" TIMESTAMP WITH TIME ZONE`);
    await queryRunner.query(`ALTER TABLE "outbox_events" ADD "park_reason" character varying(500)`);
    await queryRunner.query(
      `ALTER TABLE "outbox_events" ALTER COLUMN "created_at" SET DEFAULT clock_timestamp()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "outbox_events" ALTER COLUMN "created_at" SET DEFAULT now()`,
    );
    await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "park_reason"`);
    await queryRunner.query(`ALTER TABLE "outbox_events" DROP COLUMN "parked_at"`);
  }
}
