import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsISO4217CurrencyCode,
  IsOptional,
  IsString,
  IsUppercase,
  IsUUID,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsRupees } from '../decorators/is-rupees.decorator.js';
import { CancelReason, PaymentMethod } from '../enums.js';

// Payloads on Topic.ORDERS, written by the order service. Money is in rupees,
// as in the HTTP APIs; consumers convert it with rupeesToPaise().

/** Every event about one order names it. The order ID is also the Kafka message key. */
export abstract class OrderEventPayload {
  @IsUUID()
  public orderId: string;
}

export class OrderedItem {
  @IsUUID()
  public productId: string;

  @IsInt()
  @Min(1)
  public quantity: number;

  /** The price the customer was charged per unit, before any discount. */
  @IsRupees()
  public unitPrice: number;
}

/** A new PENDING order. The inventory service reserves its items, all or nothing. */
export class OrderCreatedPayload extends OrderEventPayload {
  @IsUUID()
  public customerId: string;

  /** Each product appears once. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique((item: OrderedItem | null) => item?.productId, {
    message: 'items must not list the same product twice',
  })
  @ValidateNested({ each: true })
  @Type(() => OrderedItem)
  public items: OrderedItem[];

  /** What the customer pays, after the discount. */
  @IsRupees()
  public totalAmount: number;

  @IsISO4217CurrencyCode()
  @IsUppercase()
  public currency: string;

  @IsEnum(PaymentMethod)
  public paymentMethod: PaymentMethod;
}

/** One line of an order, as the invoice shows it. */
export class InvoiceLine {
  @IsUUID()
  public productId: string;

  @IsString()
  @Length(1, 64)
  public sku: string;

  @IsString()
  @Length(1, 200)
  public name: string;

  @IsInt()
  @Min(1)
  public quantity: number;

  @IsRupees()
  public unitPrice: number;
}

/** Stock is reserved: the payment service charges the customer. */
export class OrderPaymentRequestedPayload extends OrderEventPayload {
  @IsUUID()
  public customerId: string;

  @IsRupees()
  public amount: number;

  @IsISO4217CurrencyCode()
  @IsUppercase()
  public currency: string;

  @IsEnum(PaymentMethod)
  public paymentMethod: PaymentMethod;

  // For the invoice. Optional: added within version 1, so requests written
  // before they existed still pass. Their invoice shows the total only.

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InvoiceLine)
  public lines?: InvoiceLine[];

  /** Before the discount. */
  @IsOptional()
  @IsRupees()
  public subtotal?: number;

  @IsOptional()
  @IsRupees()
  public discount?: number;

  @IsOptional()
  @IsString()
  @Length(1, 20)
  public couponCode?: string | null;
}

/** Paid: the inventory service turns the reservation into a sale. */
export class OrderConfirmedPayload extends OrderEventPayload {}

/** The inventory service releases the stock; the payment service refunds the order if it was paid. */
export class OrderCancelledPayload extends OrderEventPayload {
  @IsEnum(CancelReason)
  public reason: CancelReason;
}
