import { parseCalendarDate } from '../domain/calendar-date.js';
import { occurrencesBetween } from '../domain/recurrence.js';
import { buildExpenses } from './demo-account.js';

describe('buildExpenses (conta demo)', () => {
  // A demo fica no ar o ano inteiro: em 1º de janeiro ela não pode estar vazia.
  describe.each(['2027-01-01', '2028-02-29', '2027-07-15', '2027-12-31'])(
    'em %s',
    (day) => {
      const today = parseCalendarDate(day);
      const expenses = buildExpenses(today);

      it('já tem quase um ano de histórico', () => {
        const rent = expenses.find((e) => e.name === 'Aluguel')!;
        const past = occurrencesBetween(
          { frequency: rent.frequency, interval: 1, startDate: rent.startDate },
          rent.startDate,
          today,
        );
        expect(past.length).toBeGreaterThanOrEqual(12);
      });

      it('nenhum reajuste, troca de cartão ou cancelamento está no futuro', () => {
        const dates = expenses.flatMap((expense) => [
          expense.startDate,
          ...expense.amounts.map((a) => a.effectiveFrom),
          ...expense.paymentMethods.map((m) => m.effectiveFrom),
          ...(expense.deactivatedAt ? [expense.deactivatedAt] : []),
        ]);
        expect(dates.filter((date) => date > today)).toEqual([]);
      });
    },
  );
});
