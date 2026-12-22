import { Module } from '@nestjs/common';
import { PaymentMethodsModule } from '../payment-methods/payment-methods.module.js';
import { InvoicesController } from './invoices.controller.js';
import { InvoicesService } from './invoices.service.js';
import { OccurrencesController } from './occurrences.controller.js';
import { OccurrencesService } from './occurrences.service.js';
import { SummaryService } from './summary.service.js';

@Module({
  imports: [PaymentMethodsModule],
  controllers: [OccurrencesController, InvoicesController],
  providers: [OccurrencesService, SummaryService, InvoicesService],
  exports: [OccurrencesService],
})
export class OccurrencesModule {}
