import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock/clock.service.js';
import { fieldError } from '../common/http/field-error.js';
import {
  compareDates,
  daysBetween,
  parseCalendarDate,
  toDbDate,
  type CalendarDate,
} from '../domain/calendar-date.js';
import {
  groupBy,
  occurrencesWithPayments,
  totalsOf,
} from '../domain/occurrences.js';
import { MAX_BILLING_DELAY_MONTHS } from '../domain/credit-card.js';
import {
  addMonthsToYearMonth,
  firstDayOf,
  lastDayOf,
  monthOf,
  type YearMonth,
} from '../domain/year-month.js';
import { EXPENSE_INCLUDE, toSchedule } from '../expenses/expense-schedule.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { OccurrenceResponseDto } from './dto/occurrence-response.dto.js';
import {
  MAX_PERIOD_DAYS,
  OccurrencesQueryDto,
} from './dto/occurrences-query.dto.js';
import {
  InvoiceItemDto,
  OccurrencesResponseDto,
} from './dto/occurrences-response.dto.js';
import { groupInvoices, type InvoiceGroup } from './invoices.js';
import {
  toExpenseOccurrence,
  toPaymentRecord,
  type ExpenseOccurrence,
} from './occurrence-source.js';

@Injectable()
export class OccurrencesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** GET /occurrences: vencimentos do período agrupados por dia, com totais. */
  async list(
    userId: string,
    query: OccurrencesQueryDto,
  ): Promise<OccurrencesResponseDto> {
    const from = parseCalendarDate(query.from);
    const to = parseCalendarDate(query.to);
    if (compareDates(from, to) > 0) {
      throw fieldError(
        'to',
        'O fim do período deve ser igual ou posterior ao início',
      );
    }
    if (daysBetween(from, to) + 1 > MAX_PERIOD_DAYS) {
      throw fieldError(
        'to',
        `O período pode ter no máximo ${MAX_PERIOD_DAYS} dias`,
      );
    }

    const today = this.clock.today();
    const inRange = (date: CalendarDate) =>
      compareDates(date, from) >= 0 && compareDates(date, to) <= 0;

    // Busca desde 2 meses antes: as faturas que vencem no período podem ter
    // compras feitas antes dele.
    const all = (
      await this.findInPeriod(
        userId,
        firstDayOf(
          addMonthsToYearMonth(monthOf(from), -MAX_BILLING_DELAY_MONTHS),
        ),
        to,
      )
    ).filter(
      (o) =>
        !query.paymentMethodId || o.paymentMethod?.id === query.paymentMethodId,
    );

    const charges = all
      .filter((o) => inRange(o.dueDate))
      .sort(
        (a, b) =>
          compareDates(a.dueDate, b.dueDate) ||
          a.expense.name.localeCompare(b.expense.name, 'pt-BR'),
      );
    const invoices = groupInvoices(all)
      .filter((group) => inRange(group.invoice.dueDate))
      .sort((a, b) =>
        a.paymentMethod.name.localeCompare(b.paymentMethod.name, 'pt-BR'),
      );

    // O que sai da conta: o que não é cartão + as faturas (que já somam as
    // compras no cartão, então elas não contam de novo).
    const outflow = (
      dayCharges: ExpenseOccurrence[],
      dayInvoices: InvoiceGroup[],
    ) => {
      const direct = totalsOf(
        dayCharges.filter((o) => !o.billing.invoice),
        today,
      );
      const onCard = totalsOf(
        dayInvoices.flatMap((group) => group.occurrences),
        today,
      );
      return {
        expectedCents: direct.expectedCents + onCard.expectedCents,
        paidCents: direct.paidCents + onCard.paidCents,
      };
    };

    const chargesByDay = groupBy(charges, (o) => o.dueDate);
    const invoicesByDay = groupBy(invoices, (group) => group.invoice.dueDate);
    const dates = [
      ...new Set([...chargesByDay.keys(), ...invoicesByDay.keys()]),
    ].sort(compareDates);
    const period = outflow(charges, invoices);

    return {
      from,
      to,
      totalExpectedCents: period.expectedCents,
      totalPaidCents: period.paidCents,
      days: dates.map((date) => {
        const dayCharges = chargesByDay.get(date) ?? [];
        const dayInvoices = invoicesByDay.get(date) ?? [];
        const totals = outflow(dayCharges, dayInvoices);
        return {
          date,
          totalExpectedCents: totals.expectedCents,
          totalPaidCents: totals.paidCents,
          occurrences: dayCharges.map((o) =>
            OccurrenceResponseDto.from(o, today),
          ),
          invoices: dayInvoices.map((group) =>
            InvoiceItemDto.from(group, today),
          ),
        };
      }),
    };
  }

  /**
   * Todas as ocorrências (já com pagamento) dos gastos do usuário no período.
   *
   * Nada disso está gravado: o banco guarda as regras e os pagamentos, e as
   * ocorrências são calculadas agora. Por isso consultar 2030 funciona igual
   * a consultar o mês atual, sem nenhum job que "gere" meses futuros.
   */
  async findInPeriod(
    userId: string,
    from: CalendarDate,
    to: CalendarDate,
  ): Promise<ExpenseOccurrence[]> {
    const dueInPeriod = { gte: toDbDate(from), lte: toDbDate(to) };

    const expenses = await this.prisma.expense.findMany({
      where: {
        userId,
        OR: [
          // A regra pode gerar vencimentos no período...
          {
            startDate: { lte: toDbDate(to) },
            AND: [
              { OR: [{ endDate: null }, { endDate: { gte: toDbDate(from) } }] },
              {
                OR: [
                  { deactivatedAt: null },
                  { deactivatedAt: { gt: toDbDate(from) } },
                ],
              },
            ],
          },
          // ...ou existe pagamento no período (mesmo que a regra tenha mudado).
          { payments: { some: { dueDate: dueInPeriod } } },
        ],
      },
      include: {
        ...EXPENSE_INCLUDE,
        payments: { where: { dueDate: dueInPeriod } },
      },
    });

    return expenses.flatMap((expense) =>
      occurrencesWithPayments(
        toSchedule(expense),
        expense.payments.map(toPaymentRecord),
        from,
        to,
      ).map((occurrence) => toExpenseOccurrence(occurrence, expense)),
    );
  }

  /**
   * Ocorrências que PESAM nos meses de `first` a `last`: no cartão de crédito,
   * as que entram nas faturas que vencem nesses meses (mesmo que a cobrança
   * tenha sido antes); nas outras formas, as que vencem nesses meses.
   */
  async findBilledIn(
    userId: string,
    first: YearMonth,
    last: YearMonth,
  ): Promise<ExpenseOccurrence[]> {
    const charges = await this.findInPeriod(
      userId,
      firstDayOf(addMonthsToYearMonth(first, -MAX_BILLING_DELAY_MONTHS)),
      lastDayOf(last),
    );
    return charges.filter(
      ({ billing }) => billing.month >= first && billing.month <= last,
    );
  }
}
