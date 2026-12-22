import { IsOptional } from 'class-validator';
import { IsCalendarDate } from '../../common/validation/is-calendar-date.decorator.js';

/** Corpo opcional do pagamento de fatura: sem corpo, paga hoje. */
export class PayInvoiceDto {
  /** Data em que a fatura foi paga; padrão = hoje. Não pode ser no futuro. @example "2026-11-05" */
  @IsOptional()
  @IsCalendarDate()
  paidAt?: string;
}
