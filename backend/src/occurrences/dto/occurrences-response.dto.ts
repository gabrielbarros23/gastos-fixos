import { ApiProperty } from '@nestjs/swagger';
import type { CalendarDate } from '../../domain/calendar-date.js';
import { totalsOf, type OccurrenceStatus } from '../../domain/occurrences.js';
import { PaymentMethodRefDto } from '../../payment-methods/dto/payment-method-response.dto.js';
import { invoiceStatus, type InvoiceGroup } from '../invoices.js';
import { OccurrenceResponseDto } from './occurrence-response.dto.js';

const STATUSES: OccurrenceStatus[] = ['PAID', 'PENDING', 'OVERDUE'];

/** Fatura de cartão de crédito: o que sai da conta no dia em que ela vence. */
export class InvoiceItemDto {
  paymentMethod: PaymentMethodRefDto;
  /** @example "2026-10-25" */
  closingDate: string;
  /** @example "2026-11-05" */
  dueDate: string;
  /** Soma das compras da fatura */
  expectedCents: number;
  paidCents: number;
  /** Previsto das compras ainda não pagas */
  pendingCents: number;
  /** Quantas compras entram na fatura */
  occurrenceCount: number;
  paidCount: number;
  /** PAID = todas as compras pagas; OVERDUE = a fatura venceu e falta pagar algo */
  @ApiProperty({ enum: STATUSES })
  status: OccurrenceStatus;

  static from(group: InvoiceGroup, today: CalendarDate): InvoiceItemDto {
    const totals = totalsOf(group.occurrences, today);
    return {
      paymentMethod: PaymentMethodRefDto.from(group.paymentMethod),
      closingDate: group.invoice.closingDate,
      dueDate: group.invoice.dueDate,
      expectedCents: totals.expectedCents,
      paidCents: totals.paidCents,
      pendingCents: totals.pendingCents,
      occurrenceCount: totals.occurrenceCount,
      paidCount: totals.paidCount,
      status: invoiceStatus(group, today),
    };
  }
}

export class OccurrenceDayDto {
  /** @example "2026-10-10" */
  date: string;
  /**
   * O que sai da conta no dia: vencimentos fora do cartão + faturas que vencem
   * no dia. Compras no cartão ficam de fora (já contam na fatura).
   */
  totalExpectedCents: number;
  /** O que já foi pago desse total, em centavos */
  totalPaidCents: number;
  /** Todos os vencimentos do dia, inclusive compras no cartão (com `invoice`) */
  occurrences: OccurrenceResponseDto[];
  /** Faturas de cartão que vencem no dia */
  invoices: InvoiceItemDto[];
}

/**
 * Vencimentos do período agrupados por dia (só dias com vencimento ou fatura).
 * Os totais contam o que sai da conta: no cartão, pela fatura.
 */
export class OccurrencesResponseDto {
  /** @example "2026-10-01" */
  from: string;
  /** @example "2026-10-31" */
  to: string;
  totalExpectedCents: number;
  totalPaidCents: number;
  days: OccurrenceDayDto[];
}
