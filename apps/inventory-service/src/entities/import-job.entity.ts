import { sqlIn } from '@app/common';
import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ImportJobStatus } from '../domain/enums.js';

/** A refused CSV row: its line in the file and what was wrong. */
export interface ImportRowError {
  line: number;
  message: string;
}

/** One CSV bulk import and its progress (docs/plan.md, section 8.2). */
@Entity({ name: 'import_jobs' })
@Check('chk_import_jobs_status', sqlIn('status', Object.values(ImportJobStatus)))
// Every row is counted once: added or refused.
@Check(
  'chk_import_jobs_counts',
  '"success_rows" >= 0 AND "failed_rows" >= 0 AND "success_rows" + "failed_rows" <= "total_rows"',
)
export class ImportJob {
  @PrimaryGeneratedColumn('uuid', { primaryKeyConstraintName: 'pk_import_jobs' })
  public id: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  public fileName: string;

  @Column({ type: 'varchar', length: 20 })
  public status: ImportJobStatus;

  /** Data rows in the file, blank lines left out. */
  @Column({ name: 'total_rows', type: 'integer' })
  public totalRows: number;

  @Column({ name: 'success_rows', type: 'integer', default: 0 })
  public successRows: number;

  @Column({ name: 'failed_rows', type: 'integer', default: 0 })
  public failedRows: number;

  /** The first MAX_IMPORT_ERRORS_KEPT refused rows; failed_rows counts them all. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  public errors: ImportRowError[];

  /** Why the whole import stopped, when it FAILED. */
  @Column({ name: 'failure_reason', type: 'varchar', length: 500, nullable: true })
  public failureReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  public createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  public updatedAt: Date;

  @Column({ name: 'finished_at', type: 'timestamptz', nullable: true })
  public finishedAt: Date | null;
}
