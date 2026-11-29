import { ApiErrorResponse, COMMON_ERRORS, ParseIdPipe } from '@app/common';
import { Controller, Get, HttpStatus, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { PAYMENT_ID_PARAM } from '../constants.js';
import { ERRORS } from '../constants/errors.js';
import { ListPaymentsQuery } from '../dto/list-payments.query.js';
import { PaymentPageResponseDto, PaymentResponseDto } from '../dto/payment-response.dto.js';
import { toPaymentResponse } from '../mappers/payment.mapper.js';
import { PaymentsService } from '../services/payments.service.js';

/** HTTP only: validated DTO in, service call, response DTO out. */
@ApiTags('Payments')
@ApiErrorResponse(HttpStatus.INTERNAL_SERVER_ERROR, COMMON_ERRORS.INTERNAL_ERROR)
@Controller({ path: 'payments', version: '1' })
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @ApiOperation({
    summary: 'List payments',
    description:
      'Returns one page of payments, newest first. With `orderId`, finds the payment for that order: an order has at most one.',
  })
  @ApiOkResponse({ description: 'One page of payments.', type: PaymentPageResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.VALIDATION_FAILED)
  @Get()
  public async list(@Query() query: ListPaymentsQuery): Promise<PaymentPageResponseDto> {
    const page = await this.paymentsService.list(
      { orderId: query.orderId },
      { page: query.page, limit: query.limit },
    );
    return { ...page, items: page.items.map(toPaymentResponse) };
  }

  @ApiOperation({ summary: 'Get a payment', description: 'Returns one payment.' })
  @ApiParam(PAYMENT_ID_PARAM)
  @ApiOkResponse({ description: 'The payment.', type: PaymentResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, COMMON_ERRORS.INVALID_ID)
  @ApiErrorResponse(HttpStatus.NOT_FOUND, ERRORS.PAYMENT_NOT_FOUND)
  @Get(':id')
  public async getById(@Param('id', ParseIdPipe) id: string): Promise<PaymentResponseDto> {
    return toPaymentResponse(await this.paymentsService.getById(id));
  }
}
