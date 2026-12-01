import { builtWorkerFile } from '@app/common';
import { Logger, Module } from '@nestjs/common';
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
import { CsvImportParser, readCsvImportParser } from '../config/import.config.js';
import { CSV_CHUNK_PARSER, type CsvChunkParser } from '../workers/csv-chunk-parser.js';
import { CsvWorkerPool } from '../workers/csv-worker.pool.js';
import { MainThreadCsvParser } from '../workers/main-thread-csv.parser.js';

@Module({
  imports: [TypeOrmModule.forFeature([Product, Stock, ImportJob])],
  controllers: [ProductsController, ImportsController],
  providers: [
    ProductsService,
    ProductImportService,
    {
      // Read at start-up: worker threads unless CSV_IMPORT_PARSER=main-thread (for benchmarks).
      provide: CSV_CHUNK_PARSER,
      useFactory: (): CsvChunkParser => {
        const where = readCsvImportParser();
        new Logger(ProductsModule.name).log(`CSV import parses on: ${where}`);
        return where === CsvImportParser.WORKERS
          ? new CsvWorkerPool({ filename: builtWorkerFile('csv-import') })
          : new MainThreadCsvParser();
      },
    },
    { provide: PRODUCT_REPOSITORY, useClass: TypeOrmProductRepository },
    { provide: IMPORT_JOB_REPOSITORY, useClass: TypeOrmImportJobRepository },
  ],
})
export class ProductsModule {}
