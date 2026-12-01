import { ImportJobStatus } from '../../src/domain/enums.js';
import { toImportFile, toImportJobResponse } from '../../src/mappers/import-job.mapper.js';
import { IMPORT_JOB_ID, anImportJob } from '../builders/product.builder.js';

describe('toImportJobResponse', () => {
  it('shows the progress, with the refused rows in file order', () => {
    const job = anImportJob({
      totalRows: 10,
      successRows: 6,
      failedRows: 2,
      errors: [
        { line: 9, message: 'sku TEE-1 already exists' },
        { line: 3, message: 'price is required' },
      ],
    });

    expect(toImportJobResponse(job)).toEqual({
      id: IMPORT_JOB_ID,
      fileName: 'products.csv',
      status: ImportJobStatus.RUNNING,
      totalRows: 10,
      processedRows: 8,
      successRows: 6,
      failedRows: 2,
      errors: [
        { line: 3, message: 'price is required' },
        { line: 9, message: 'sku TEE-1 already exists' },
      ],
      failureReason: null,
      createdAt: '2026-11-30T10:00:00.000Z',
      finishedAt: null,
    });
  });

  it('gives the finish time and reason of a failed import', () => {
    const job = anImportJob({
      status: ImportJobStatus.FAILED,
      failureReason: 'connection terminated',
      finishedAt: new Date('2026-11-30T10:00:05.000Z'),
    });

    expect(toImportJobResponse(job)).toMatchObject({
      status: 'FAILED',
      failureReason: 'connection terminated',
      finishedAt: '2026-11-30T10:00:05.000Z',
    });
  });
});

describe('toImportFile', () => {
  it('decodes the upload as UTF-8 text, keeping its name', () => {
    expect(
      toImportFile({
        originalname: 'tees.csv',
        buffer: Buffer.from('sku,name\nTÉE-1,Café', 'utf8'),
      }),
    ).toEqual({ fileName: 'tees.csv', content: 'sku,name\nTÉE-1,Café' });
  });

  it('passes on a missing file as missing', () => {
    expect(toImportFile(undefined)).toBeUndefined();
  });
});
