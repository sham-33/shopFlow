import type { EntityManager } from 'typeorm';
import type { ImportJobStatus } from '../domain/enums.js';
import type { ImportJob, ImportRowError } from '../entities/import-job.entity.js';

/** Rows handled since the last progress update. */
export interface ImportProgress {
  successRows: number;
  failedRows: number;
  /** Details to add to the job's list; may be fewer than failedRows. */
  errors: ImportRowError[];
}

export interface ImportJobRepository {
  /** A new RUNNING job. */
  create(job: { fileName: string; totalRows: number }, manager?: EntityManager): Promise<ImportJob>;

  findById(id: string, manager?: EntityManager): Promise<ImportJob | null>;

  /** Adds to the counts and the error list in one UPDATE, so concurrent readers always see a consistent job. */
  recordProgress(id: string, progress: ImportProgress, manager?: EntityManager): Promise<void>;

  finish(
    id: string,
    status: ImportJobStatus.COMPLETED | ImportJobStatus.FAILED,
    failureReason: string | null,
    manager?: EntityManager,
  ): Promise<void>;
}

/** Injection token for ImportJobRepository. */
export const IMPORT_JOB_REPOSITORY = Symbol('IMPORT_JOB_REPOSITORY');
