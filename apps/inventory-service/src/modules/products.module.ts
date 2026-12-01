import { builtWorkerFile } from '@app/common';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ImportsController } from '../controllers/imports.controller.js';
import { ProductsController } from '../controllers/products.controller.js';
import { ImportJob } from '../entities/import-job.entity.js';
import { Product } from '../entities/product.entity.js';
import { Stock } from '../entities/stock.entity.js';
import { IMPORT_JOB_REPOSITORY } from '../repository/import-job.repository.js';
import { PRODUCT_REPOSITORY } from '../repository/product.repository.js';
import { TypeOrmImportJobRepository } from '../repository/typeorm-import-job.repository.js';
import { TypeOrmProductRepository } from '../repository/typeorm-product.repository.js';
import { ProductImportService } from '../services/product-import.service.js';
import { ProductsService } from '../services/products.service.js';
import { CSV_WORKER_POOL_OPTIONS, CsvWorkerPool } from '../workers/csv-worker.pool.js';

@Module({
  imports: [TypeOrmModule.forFeature([Product, Stock, ImportJob])],
  controllers: [ProductsController, ImportsController],
  providers: [
    ProductsService,
    ProductImportService,
    CsvWorkerPool,
    {
      provide: CSV_WORKER_POOL_OPTIONS,
      useFactory: () => ({ filename: builtWorkerFile('csv-import') }),
    },
    { provide: PRODUCT_REPOSITORY, useClass: TypeOrmProductRepository },
    { provide: IMPORT_JOB_REPOSITORY, useClass: TypeOrmImportJobRepository },
  ],
})
export class ProductsModule {}
