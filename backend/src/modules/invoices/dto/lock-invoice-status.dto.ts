import { IsEnum } from 'class-validator';

import { InvoiceStatus } from '../invoices.types';

export class LockInvoiceStatusDto {
  @IsEnum(InvoiceStatus)
  status!: InvoiceStatus;
}
