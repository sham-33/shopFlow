import { ApiProperty } from '@nestjs/swagger';

/** What every wallet endpoint returns. Never the TypeORM entity itself. */
export class WalletResponseDto {
  @ApiProperty({ format: 'uuid', example: '11111111-1111-4111-8111-111111111111' })
  public customerId: string;

  @ApiProperty({ description: 'Balance in rupees', example: 1500 })
  public balance: number;

  @ApiProperty({ description: 'ISO 4217 currency code', example: 'INR' })
  public currency: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-29T10:00:00.000Z' })
  public createdAt: string;

  @ApiProperty({ format: 'date-time', example: '2026-11-29T10:00:00.000Z' })
  public updatedAt: string;
}
