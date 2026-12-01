import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager, type Repository } from 'typeorm';
import { ImportJobStatus } from '../domain/enums.js';
import { ImportJob } from '../entities/import-job.entity.js';
import type { ImportJobRepository, ImportProgress } from './import-job.repository.js';

@Injectable()
export class TypeOrmImportJobRepository implements ImportJobRepository {
  constructor(private readonly dataSource: DataSource) {}

  public create(
    { fileName, totalRows }: { fileName: string; totalRows: number },
    manager?: EntityManager,
  ): Promise<ImportJob> {
    const jobs = this.jobs(manager);
    return jobs.save(jobs.create({ fileName, totalRows, status: ImportJobStatus.RUNNING }));
  }

  public findById(id: string, manager?: EntityManager): Promise<ImportJob | null> {
    return this.jobs(manager).findOneBy({ id });
  }

  public async recordProgress(
    id: string,
    { successRows, failedRows, errors }: ImportProgress,
    manager?: EntityManager,
  ): Promise<void> {
    await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(ImportJob)
      .set({
        successRows: () => 'success_rows + :successRows',
        failedRows: () => 'failed_rows + :failedRows',
        errors: () => 'errors || CAST(:errors AS jsonb)',
      })
      .where('id = :id', { id })
      .setParameters({ successRows, failedRows, errors: JSON.stringify(errors) })
      .execute();
  }

  public async finish(
    id: string,
    status: ImportJobStatus.COMPLETED | ImportJobStatus.FAILED,
    failureReason: string | null,
    manager?: EntityManager,
  ): Promise<void> {
    await (manager ?? this.dataSource.manager)
      .createQueryBuilder()
      .update(ImportJob)
      .set({ status, failureReason, finishedAt: () => 'now()' })
      .where('id = :id', { id })
      .execute();
  }

  private jobs(manager?: EntityManager): Repository<ImportJob> {
    return (manager ?? this.dataSource.manager).getRepository(ImportJob);
  }
}
