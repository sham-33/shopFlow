import { CommonModule, type ErrorResponseBody, setupApp } from '@app/common';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { Mocked } from 'vitest';
import { API_DOCS } from '../../src/constants.js';
import { ImportsController } from '../../src/controllers/imports.controller.js';
import { ImportJobNotFoundException } from '../../src/exceptions/import-job-not-found.exception.js';
import { ProductImportService } from '../../src/services/product-import.service.js';
import { IMPORT_JOB_ID, anImportJob } from '../builders/product.builder.js';

// The controller runs behind the real HTTP stack; only the service is mocked.
describe('ImportsController', () => {
  let app: INestApplication<App>;
  const service: Mocked<Pick<ProductImportService, 'getJob'>> = {
    getJob: vi.fn<ProductImportService['getJob']>(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CommonModule.forRoot({ serviceName: 'inventory-service' })],
      controllers: [ImportsController],
      providers: [{ provide: ProductImportService, useValue: service }],
    }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: true });
    setupApp(app, API_DOCS);
    await app.init();
  });

  afterEach(() => {
    vi.resetAllMocks();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  describe('GET /api/v1/imports/:jobId', () => {
    it('returns the job with its progress', async () => {
      service.getJob.mockResolvedValue(anImportJob({ successRows: 2, failedRows: 1 }));

      const res = await http().get(`/api/v1/imports/${IMPORT_JOB_ID}`).expect(200);

      expect(service.getJob).toHaveBeenCalledWith(IMPORT_JOB_ID);
      expect(res.body).toMatchObject({ id: IMPORT_JOB_ID, status: 'RUNNING', processedRows: 3 });
    });

    it('returns 400 INVALID_ID for a job ID that is not a UUID', async () => {
      const res = await http().get('/api/v1/imports/job-1').expect(400);

      expect((res.body as ErrorResponseBody).code).toBe('INVALID_ID');
    });

    it('returns 404 IMPORT_JOB_NOT_FOUND when there is no such job', async () => {
      service.getJob.mockRejectedValue(new ImportJobNotFoundException(IMPORT_JOB_ID));

      const res = await http().get(`/api/v1/imports/${IMPORT_JOB_ID}`).expect(404);

      expect(res.body).toMatchObject({
        code: 'IMPORT_JOB_NOT_FOUND',
        details: { jobId: IMPORT_JOB_ID },
      });
    });
  });
});
