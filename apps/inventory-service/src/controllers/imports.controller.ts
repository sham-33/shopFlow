import { ApiErrorResponse, COMMON_ERRORS, ParseIdPipe } from '@app/common';
import { Controller, Get, HttpStatus, Param } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { IMPORT_JOB_ID_PARAM } from '../constants.js';
import { ERRORS } from '../constants/errors.js';
import { ImportJobResponseDto } from '../dto/import-job-response.dto.js';
import { toImportJobResponse } from '../mappers/import-job.mapper.js';
import { ProductImportService } from '../services/product-import.service.js';

/** HTTP only: the progress of CSV bulk imports started at POST /api/v1/products/bulk-import. */
@ApiTags('Products')
@ApiErrorResponse(HttpStatus.INTERNAL_SERVER_ERROR, COMMON_ERRORS.INTERNAL_ERROR)
@Controller({ path: 'imports', version: '1' })
export class ImportsController {
  constructor(private readonly importService: ProductImportService) {}

  @ApiOperation({
    summary: 'Get an import job',
    description:
      'Shows how far a CSV bulk import is: rows added, rows refused and why. Poll it until the status is COMPLETED or FAILED.',
  })
  @ApiParam(IMPORT_JOB_ID_PARAM)
  @ApiOkResponse({ description: 'The import job.', type: ImportJobResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.INVALID_ID)
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.IMPORT_JOB_NOT_FOUND)
  @Get(':jobId')
  public async getById(@Param('jobId', ParseIdPipe) jobId: string): Promise<ImportJobResponseDto> {
    return toImportJobResponse(await this.importService.getJob(jobId));
  }
}
