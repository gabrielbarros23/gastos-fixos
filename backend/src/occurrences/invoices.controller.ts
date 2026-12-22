import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../common/auth/auth-user.js';
import { CurrentUser } from '../common/auth/current-user.decorator.js';
import { CalendarDateParam } from '../common/http/calendar-date-param.js';
import { UuidParam } from '../common/http/uuid-param.js';
import type { CalendarDate } from '../domain/calendar-date.js';
import { InvoiceItemDto } from './dto/occurrences-response.dto.js';
import { PayInvoiceDto } from './dto/pay-invoice.dto.js';
import { InvoicesService } from './invoices.service.js';

@ApiTags('payments')
@ApiBearerAuth()
@ApiParam({
  name: 'dueDate',
  example: '2026-11-05',
  description: 'Vencimento da fatura (AAAA-MM-DD)',
})
@Controller('payment-methods/:paymentMethodId/invoices/:dueDate/payment')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  /**
   * Paga a fatura inteira: marca como pagas todas as compras dela que estão em
   * aberto, cada uma com o próprio valor. Sem corpo, paga hoje. Idempotente.
   */
  @Put()
  markPaid(
    @CurrentUser() user: AuthUser,
    @UuidParam('paymentMethodId') paymentMethodId: string,
    @CalendarDateParam('dueDate') dueDate: CalendarDate,
    @Body() dto: PayInvoiceDto,
  ): Promise<InvoiceItemDto> {
    return this.invoices.markPaid(user.id, paymentMethodId, dueDate, dto);
  }

  /** Desmarca o pagamento de todas as compras da fatura (idempotente) */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  unmarkPaid(
    @CurrentUser() user: AuthUser,
    @UuidParam('paymentMethodId') paymentMethodId: string,
    @CalendarDateParam('dueDate') dueDate: CalendarDate,
  ): Promise<void> {
    return this.invoices.unmarkPaid(user.id, paymentMethodId, dueDate);
  }
}
