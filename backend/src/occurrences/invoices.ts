import { compareDates, type CalendarDate } from '../domain/calendar-date.js';
import type { Invoice } from '../domain/credit-card.js';
import {
  groupBy,
  totalsOf,
  type OccurrenceStatus,
} from '../domain/occurrences.js';
import type { PaymentMethod } from '../generated/prisma/client.js';
import type { ExpenseOccurrence } from './occurrence-source.js';

/** Uma fatura de cartão: as compras de um cartão que vencem juntas. */
export interface InvoiceGroup {
  paymentMethod: PaymentMethod;
  invoice: Invoice;
  occurrences: ExpenseOccurrence[];
}

/** Agrupa as compras no cartão de crédito por fatura (cartão + vencimento). */
export function groupInvoices(
  occurrences: readonly ExpenseOccurrence[],
): InvoiceGroup[] {
  const onCard = occurrences.filter(
    (o) => o.billing.invoice !== null && o.paymentMethod !== null,
  );
  return [
    ...groupBy(
      onCard,
      (o) => `${o.paymentMethod!.id}|${o.billing.invoice!.dueDate}`,
    ).values(),
  ].map((items) => ({
    paymentMethod: items[0].paymentMethod!,
    invoice: items[0].billing.invoice!,
    occurrences: items,
  }));
}

/** Paga só quando todas as compras foram pagas; atrasada depois do vencimento. */
export function invoiceStatus(
  group: InvoiceGroup,
  today: CalendarDate,
): OccurrenceStatus {
  const totals = totalsOf(group.occurrences, today);
  if (totals.paidCount === totals.occurrenceCount) return 'PAID';
  return compareDates(group.invoice.dueDate, today) < 0 ? 'OVERDUE' : 'PENDING';
}
