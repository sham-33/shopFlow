import { type Page, PageMetaDto } from '@app/common';
import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod, PaymentStatus } from '../domain/enums.js';

/** What every payment endpoint returns. Never the TypeORM entity itself. */
export class PaymentResponseDto {
  @ApiProperty({ format: 'uuid', example: 'c3a1b2d4-5e6f-4a7b-8c9d-0e1f2a3b4c5d' })
  public id: string;

  @ApiProperty({ format: 'uuid', example: '0b5a1f9e-3c2d-4e8f-9a7b-6c5d4e3f2a1b' })
  public orderId: string;

  @ApiProperty({ format: 'uuid', example: '11111111-1111-4111-8111-111111111111' })
  public customerId: string;

  @ApiProperty({ description: 'Amount in rupees', example: 1079.09 })
  public amount: number;

  @ApiProperty({ description: 'ISO 4217 currency code', example: 'INR' })
  public currency: string;

  @ApiProperty({ enum: PaymentMethod, example: PaymentMethod.WALLET })
  public method: PaymentMethod;

  @ApiProperty({ enum: PaymentStatus, example: PaymentStatus.COMPLETED })
  public status: PaymentStatus;

  @ApiProperty({
    description: 'Why the payment failed; null unless status is FAILED',
    example: null,
    nullable: true,
    type: String,
  })
  public failureReason: string | null;

  @ApiProperty({
    description: 'Whether the invoice PDF can be downloaded at GET /api/v1/payments/{id}/invoice',
    example: true,
  })
  public hasInvoice: boolean;

  @ApiProperty({ format: 'date-time', example: '2026-11-29T10:00:00.000Z' })
  public createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-29T10:00:00.000Z' })
  public updatedAt: string;
}

/** Response of GET /api/v1/payments. */
export class PaymentPageResponseDto implements Page<PaymentResponseDto> {
  @ApiProperty({ type: [PaymentResponseDto] })
  public items: PaymentResponseDto[];

  @ApiProperty({ type: PageMetaDto })
  public meta: PageMetaDto;
}
