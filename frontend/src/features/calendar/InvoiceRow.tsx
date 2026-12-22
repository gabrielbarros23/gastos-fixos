import styled from 'styled-components';
import { errorMessage } from '../../api/errors';
import { usePayInvoice, useUnpayInvoice } from '../../api/occurrences';
import type { InvoiceItem } from '../../api/types';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Card';
import { PaymentMethodIcon } from '../../components/ui/PaymentMethodIcon';
import { useToast } from '../../components/ui/Toast';
import { todayIso } from '../../lib/dates';
import { formatCents, pluralize } from '../../lib/format';
import { invoiceClosingLabel, paymentMethodLabel } from '../../lib/payment-methods';
import { STATUS_TONE } from './status';

const Item = styled.li`
  display: flex;
  flex-direction: column;
  gap: ${({ theme }) => theme.space[3]};
  padding: ${({ theme }) => theme.space[4]};
  margin-bottom: ${({ theme }) => theme.space[4]};
  border: 1px solid ${({ theme }) => theme.colors.border};
  border-radius: ${({ theme }) => theme.radius.md};
  background: ${({ theme }) => theme.colors.surfaceMuted};
`;

const Top = styled.div`
  display: flex;
  align-items: center;
  gap: ${({ theme }) => theme.space[3]};
`;

const Info = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;

  strong {
    font-weight: ${({ theme }) => theme.font.weight.semibold};
  }
  small {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: ${({ theme }) => theme.space[2]};
    font-size: ${({ theme }) => theme.font.size.xs};
    color: ${({ theme }) => theme.colors.textMuted};
  }
`;

const Amount = styled.div`
  text-align: right;
  font-weight: ${({ theme }) => theme.font.weight.semibold};
  white-space: nowrap;

  small {
    display: block;
    font-size: ${({ theme }) => theme.font.size.xs};
    font-weight: ${({ theme }) => theme.font.weight.regular};
    color: ${({ theme }) => theme.colors.textMuted};
  }
`;

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${({ theme }) => theme.space[2]};
`;

const INVOICE_STATUS_LABEL = {
  PAID: 'Paga',
  PENDING: 'A vencer',
  OVERDUE: 'Atrasada',
} as const;

/**
 * Fatura de cartão no dia em que ela vence: é o que sai da conta. Pagar a
 * fatura marca como pagas todas as compras dela de uma vez.
 */
export function InvoiceRow({ invoice }: { invoice: InvoiceItem }) {
  const toast = useToast();
  const pay = usePayInvoice();
  const unpay = useUnpayInvoice();
  const key = { paymentMethodId: invoice.paymentMethod.id, dueDate: invoice.dueDate };
  const name = `Fatura ${paymentMethodLabel(invoice.paymentMethod)}`;
  const partiallyPaid = invoice.paidCount > 0 && invoice.status !== 'PAID';

  return (
    <Item>
      <Top>
        <PaymentMethodIcon method={invoice.paymentMethod} size={32} />
        <Info>
          <strong>{name}</strong>
          <small>
            {invoiceClosingLabel(invoice.closingDate, todayIso())} ·{' '}
            {pluralize(invoice.occurrenceCount, 'compra', 'compras')}
            <Badge $tone={STATUS_TONE[invoice.status]}>
              {INVOICE_STATUS_LABEL[invoice.status]}
            </Badge>
          </small>
        </Info>
        <Amount>
          {formatCents(invoice.expectedCents)}
          {invoice.status === 'PAID' ? (
            <small>pago {formatCents(invoice.paidCents)}</small>
          ) : (
            partiallyPaid && <small>falta {formatCents(invoice.pendingCents)}</small>
          )}
        </Amount>
      </Top>
      <Actions>
        {invoice.status !== 'PAID' && (
          <Button
            size="sm"
            loading={pay.isPending}
            onClick={() =>
              pay.mutate(key, {
                onSuccess: () => toast.success(`${name}: paga`),
                onError: (error) => toast.error(errorMessage(error)),
              })
            }
          >
            Pagar fatura
          </Button>
        )}
        {invoice.paidCount > 0 && (
          <Button
            variant="ghost"
            size="sm"
            loading={unpay.isPending}
            onClick={() =>
              unpay.mutate(key, {
                onSuccess: () => toast.success(`${name}: pagamento desmarcado`),
                onError: (error) => toast.error(errorMessage(error)),
              })
            }
          >
            Desmarcar
          </Button>
        )}
      </Actions>
    </Item>
  );
}
