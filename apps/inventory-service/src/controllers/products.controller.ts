import { ApiErrorResponse, COMMON_ERRORS, ParseIdPipe } from '@app/common';
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiAcceptedResponse,
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { MAX_IMPORT_FILE_BYTES, PRODUCT_CSV_HEADER, PRODUCT_ID_PARAM } from '../constants.js';
import { ERRORS } from '../constants/errors.js';
import { CreateProductDto } from '../dto/create-product.dto.js';
import { ImportJobResponseDto } from '../dto/import-job-response.dto.js';
import { ListProductsQuery } from '../dto/list-products.query.js';
import { ProductPageResponseDto, ProductResponseDto } from '../dto/product-response.dto.js';
import { RestockProductDto } from '../dto/restock-product.dto.js';
import { UpdateProductDto } from '../dto/update-product.dto.js';
import { toNewProduct, toProductChanges, toProductResponse } from '../mappers/product.mapper.js';
import {
  toImportFile,
  toImportJobResponse,
  type UploadedCsv,
} from '../mappers/import-job.mapper.js';
import { ProductImportService } from '../services/product-import.service.js';
import { ProductsService } from '../services/products.service.js';

/** HTTP only: validated DTO in, service call, response DTO out. */
@ApiTags('Products')
@ApiErrorResponse(HttpStatus.INTERNAL_SERVER_ERROR, COMMON_ERRORS.INTERNAL_ERROR)
@Controller({ path: 'products', version: '1' })
export class ProductsController {
  constructor(
    private readonly productsService: ProductsService,
    private readonly importService: ProductImportService,
  ) {}

  @ApiOperation({
    summary: 'Create a product',
    description:
      'Adds a product to the catalogue together with its starting stock, in one transaction. The SKU must be unique and cannot change later.',
  })
  @ApiCreatedResponse({
    description: 'The product was created.',
    type: ProductResponseDto,
  })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.VALIDATION_FAILED)
  @ApiErrorResponse(HttpStatus.CONFLICT, ERRORS.DUPLICATE_SKU)
  @Post()
  public async create(@Body() dto: CreateProductDto): Promise<ProductResponseDto> {
    const product = await this.productsService.create(toNewProduct(dto));
    return toProductResponse(product);
  }

  @ApiOperation({
    summary: 'List products',
    description:
      'Returns one page of products with their stock, newest first. `search` matches anywhere in the name or SKU, ignoring case.',
  })
  @ApiOkResponse({
    description: 'One page of products.',
    type: ProductPageResponseDto,
  })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.VALIDATION_FAILED)
  @Get()
  public async list(@Query() query: ListProductsQuery): Promise<ProductPageResponseDto> {
    const page = await this.productsService.list(
      { search: query.search },
      { page: query.page, limit: query.limit },
    );
    return { ...page, items: page.items.map(toProductResponse) };
  }

  @ApiOperation({
    summary: 'Get a product',
    description: 'Returns one product with its available and reserved stock.',
  })
  @ApiParam(PRODUCT_ID_PARAM)
  @ApiOkResponse({ description: 'The product.', type: ProductResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.INVALID_ID)
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.PRODUCT_NOT_FOUND)
  @Get(':id')
  public async getById(@Param('id', ParseIdPipe) id: string): Promise<ProductResponseDto> {
    return toProductResponse(await this.productsService.getById(id));
  }

  @ApiOperation({
    summary: 'Update a product',
    description:
      'Changes the name, price or active flag. Send only the fields to change. The SKU cannot change.',
  })
  @ApiParam(PRODUCT_ID_PARAM)
  @ApiOkResponse({
    description: 'The updated product.',
    type: ProductResponseDto,
  })
  @ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    COMMON_ERRORS.INVALID_ID,
    COMMON_ERRORS.VALIDATION_FAILED,
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.PRODUCT_NOT_FOUND)
  @Patch(':id')
  public async update(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: UpdateProductDto,
  ): Promise<ProductResponseDto> {
    const product = await this.productsService.update(id, toProductChanges(dto));
    return toProductResponse(product);
  }

  @ApiOperation({
    summary: 'Restock a product',
    description:
      'Adds units to the available stock in one atomic update, so restocks and reservations running at the same time never overwrite each other.',
  })
  @ApiParam(PRODUCT_ID_PARAM)
  @ApiOkResponse({
    description: 'The product with its new stock.',
    type: ProductResponseDto,
  })
  @ApiErrorResponse(
    HttpStatus.BAD_REQUEST,
    COMMON_ERRORS.INVALID_ID,
    COMMON_ERRORS.VALIDATION_FAILED,
  )
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.PRODUCT_NOT_FOUND)
  @Post(':id/restock')
  @HttpCode(HttpStatus.OK)
  public async restock(
    @Param('id', ParseIdPipe) id: string,
    @Body() dto: RestockProductDto,
  ): Promise<ProductResponseDto> {
    const product = await this.productsService.restock(id, dto.quantity);
    return toProductResponse(product);
  }

  @ApiOperation({
    summary: 'Import products from a CSV file',
    description: `Upload a CSV whose first line is \`${PRODUCT_CSV_HEADER}\`, one product per line, up to 100,000 rows and 10 MB. The answer comes at once with an import job: worker threads check each row against the same rules as creating one product, and valid rows are added in batches. A row with a taken SKU is refused, not overwritten. Follow the job at GET /api/v1/imports/{jobId}.`,
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: `CSV: ${PRODUCT_CSV_HEADER}` },
      },
    },
  })
  @ApiAcceptedResponse({ description: 'The import started.', type: ImportJobResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, ERRORS.INVALID_IMPORT_FILE)
  @ApiResponse({
    status: HttpStatus.PAYLOAD_TOO_LARGE,
    description: 'The file is larger than 10 MB (code PAYLOAD_TOO_LARGE).',
  })
  @Post('bulk-import')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_IMPORT_FILE_BYTES, files: 1 } }),
  )
  public async bulkImport(
    @UploadedFile() upload: UploadedCsv | undefined,
  ): Promise<ImportJobResponseDto> {
    const { job } = await this.importService.start(toImportFile(upload));
    return toImportJobResponse(job);
  }
}
