import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';
import { MAX_TOP_UP_RUPEES } from '../constants.js';

/** Body of POST /api/v1/wallets/:customerId/top-up. */
export class TopUpWalletDto {
  @ApiProperty({
    description: 'Rupees to add, with at most 2 decimals',
    example: 500,
    minimum: 0.01,
    maximum: MAX_TOP_UP_RUPEES,
  })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(MAX_TOP_UP_RUPEES)
  public amount: number;
}
