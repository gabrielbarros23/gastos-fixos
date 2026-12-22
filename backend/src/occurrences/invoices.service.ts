import { Injectable, NotFoundException } from '@nestjs/common';
import { Clock } from '../common/clock/clock.service.js';
import { fieldError } from '../common/http/field-error.js';
import {
  compareDates,
  parseCalendarDate,
  toDbDate,
  type CalendarDate,
} from '../domain/calendar-date.js';
import {
  invoiceDueIn,
  MAX_BILLING_DELAY_MONTHS,
} from '../domain/credit-card.js';
import {
  addMonthsToYearMonth,
  firstDayOf,
  monthOf,
} from '../domain/year-month.js';
import { cardCycleOf } from '../expenses/expense-schedule.js';
import { PaymentMethodsService } from '../payment-methods/payment-methods.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { InvoiceItemDto } from './dto/occurrences-response.dto.js';
import { PayInvoiceDto } from './dto/pay-invoice.dto.js';
import { groupInvoices, type InvoiceGroup } from './invoices.js';
import { OccurrencesService } from './occurrences.service.js';

/**
 * Pagar a fatura inteira de uma vez. A fatura não é gravada: ela é o grupo de
 * compras de um cartão que vencem juntas. Pagar a fatura é marcar como pagas
 * todas as compras dela (cada uma com o próprio valor).
 */
@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly occurrences: OccurrencesService,
    private readonly paymentMethods: PaymentMethodsService,
    private readonly clock: Clock,
  ) {}

  /** Marca como pagas as compras ainda em aberto da fatura. Idempotente. */
  async markPaid(
    userId: string,
    paymentMethodId: string,
    dueDate: CalendarDate,
    dto: PayInvoiceDto,
  ): Promise<InvoiceItemDto> {
    const today = this.clock.today();
    const paidAt = dto.paidAt ? parseCalendarDate(dto.paidAt) : today;
    if (compareDates(paidAt, today) > 0) {
      throw fieldError(
        'paidAt',
        'A data de pagamento não pode estar no futuro',
      );
    }

    const group = await this.findInvoice(userId, paymentMethodId, dueDate);
    const unpaid = group.occurrences.filter((o) => !o.payment);
    // skipDuplicates: se outra requisição pagou uma compra no meio do caminho,
    // a chave única (expense_id, due_date) evita o pagamento em dobro.
    await this.prisma.payment.createMany({
      data: unpaid.map((o) => ({
        expenseId: o.expense.id,
        dueDate: toDbDate(o.dueDate),
        paidAmountCents: o.expectedAmountCents,
        paidAt: toDbDate(paidAt),
      })),
      skipDuplicates: true,
    });

    return InvoiceItemDto.from(
      await this.findInvoice(userId, paymentMethodId, dueDate),
      today,
    );
  }

  /** Desmarca o pagamento de todas as compras da fatura. Idempotente. */
  async unmarkPaid(
    userId: string,
    paymentMethodId: string,
    dueDate: CalendarDate,
  ): Promise<void> {
    const group = await this.findInvoice(userId, paymentMethodId, dueDate);
    if (group.occurrences.length === 0) return;
    await this.prisma.payment.deleteMany({
      where: {
        OR: group.occurrences.map((o) => ({
          expenseId: o.expense.id,
          dueDate: toDbDate(o.dueDate),
        })),
      },
    });
  }

  /**
   * As compras da fatura que vence em `dueDate`. 404 se o cartão não for do
   * usuário, não for cartão de crédito ou não tiver fatura vencendo nesse dia.
   */
  private async findInvoice(
    userId: string,
    paymentMethodId: string,
    dueDate: CalendarDate,
  ): Promise<InvoiceGroup> {
    const method = await this.paymentMethods.findOwned(userId, paymentMethodId);
    const cycle = cardCycleOf(method);
    const invoice = cycle && invoiceDueIn(monthOf(dueDate), cycle);
    if (!invoice || invoice.dueDate !== dueDate) {
      throw new NotFoundException(
        'Este cartão não tem fatura vencendo nesta data',
      );
    }

    const charges = await this.occurrences.findInPeriod(
      userId,
      firstDayOf(
        addMonthsToYearMonth(monthOf(dueDate), -MAX_BILLING_DELAY_MONTHS),
      ),
      dueDate,
    );
    const group = groupInvoices(charges).find(
      (g) => g.paymentMethod.id === method.id && g.invoice.dueDate === dueDate,
    );
    return group ?? { paymentMethod: method, invoice, occurrences: [] };
  }
}
