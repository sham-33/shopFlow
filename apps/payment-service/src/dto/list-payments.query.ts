import { PaginationQueryDto } from '@app/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

/** Query of GET /api/v1/payments?orderId=&page=&limit= */
export class ListPaymentsQuery extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: "Only this order's payment" })
  @IsOptional()
  @IsUUID()
  public orderId?: string;
}
