import { ApiProperty } from '@nestjs/swagger';
import { ImportJobStatus } from '../domain/enums.js';

export class ImportRowErrorDto {
  @ApiProperty({ description: 'Line in the file; the header is line 1', example: 7 })
  public line: number;

  @ApiProperty({ description: 'What was wrong', example: 'price must not be less than 0' })
  public message: string;
}

/** A CSV bulk import and its progress. */
export class ImportJobResponseDto {
  @ApiProperty({ format: 'uuid', example: '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f' })
  public id: string;

  @ApiProperty({ example: 'products.csv' })
  public fileName: string;

  @ApiProperty({ enum: ImportJobStatus, example: ImportJobStatus.RUNNING })
  public status: ImportJobStatus;

  @ApiProperty({ description: 'Data rows in the file, blank lines left out', example: 50000 })
  public totalRows: number;

  @ApiProperty({ description: 'Rows handled so far: added or refused', example: 12000 })
  public processedRows: number;

  @ApiProperty({ description: 'Products added', example: 11982 })
  public successRows: number;

  @ApiProperty({ description: 'Rows refused', example: 18 })
  public failedRows: number;

  @ApiProperty({
    description: 'The first 1,000 refused rows, in file order; failedRows counts them all',
    type: [ImportRowErrorDto],
  })
  public errors: ImportRowErrorDto[];

  @ApiProperty({
    description: 'Why the import stopped, when it FAILED',
    example: null,
    nullable: true,
    type: String,
  })
  public failureReason: string | null;

  @ApiProperty({ format: 'date-time', example: '2026-11-30T10:00:00.000Z' })
  public createdAt: string;

  @ApiProperty({
    format: 'date-time',
    nullable: true,
    type: String,
    example: '2026-11-30T10:00:04.512Z',
  })
  public finishedAt: string | null;
}
