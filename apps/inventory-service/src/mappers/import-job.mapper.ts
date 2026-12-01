import type { ImportJobResponseDto } from '../dto/import-job-response.dto.js';
import type { ImportJob } from '../entities/import-job.entity.js';
import type { ImportFile } from '../services/product-import.service.js';

/** The parts of a multer upload the import reads. */
export interface UploadedCsv {
  originalname: string;
  buffer: Buffer;
}

export function toImportFile(upload: UploadedCsv | undefined): ImportFile | undefined {
  return upload && { fileName: upload.originalname, content: upload.buffer.toString('utf8') };
}

export function toImportJobResponse(job: ImportJob): ImportJobResponseDto {
  return {
    id: job.id,
    fileName: job.fileName,
    status: job.status,
    totalRows: job.totalRows,
    processedRows: job.successRows + job.failedRows,
    successRows: job.successRows,
    failedRows: job.failedRows,
    errors: [...job.errors].sort((a, b) => a.line - b.line),
    failureReason: job.failureReason,
    createdAt: job.createdAt.toISOString(),
    finishedAt: job.finishedAt?.toISOString() ?? null,
  };
}
