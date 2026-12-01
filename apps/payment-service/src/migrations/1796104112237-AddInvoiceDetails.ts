import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddInvoiceDetails1796104112237 implements MigrationInterface {
  name = 'AddInvoiceDetails1796104112237';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" ADD "invoice_details" jsonb`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "payments" DROP COLUMN "invoice_details"`);
  }
}
