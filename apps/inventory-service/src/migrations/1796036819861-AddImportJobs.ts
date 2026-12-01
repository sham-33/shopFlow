import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddImportJobs1796036819861 implements MigrationInterface {
  name = 'AddImportJobs1796036819861';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "import_jobs" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "file_name" character varying(255) NOT NULL, "status" character varying(20) NOT NULL, "total_rows" integer NOT NULL, "success_rows" integer NOT NULL DEFAULT '0', "failed_rows" integer NOT NULL DEFAULT '0', "errors" jsonb NOT NULL DEFAULT '[]', "failure_reason" character varying(500), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "finished_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "chk_import_jobs_counts" CHECK ("success_rows" >= 0 AND "failed_rows" >= 0 AND "success_rows" + "failed_rows" <= "total_rows"), CONSTRAINT "chk_import_jobs_status" CHECK ("status" IN ('RUNNING', 'COMPLETED', 'FAILED')), CONSTRAINT "pk_import_jobs" PRIMARY KEY ("id"))`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "import_jobs"`);
  }
}
