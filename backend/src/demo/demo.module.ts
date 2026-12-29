import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { QUEUES } from '../common/queues/queues.js';
import { DemoResetProcessor, DemoResetScheduler } from './demo-reset.js';

const DAY_SECONDS = 24 * 60 * 60;

/** Só é carregado com DEMO_MODE=true (ver AppModule). */
@Module({
  imports: [
    BullModule.registerQueue({
      name: QUEUES.demo,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 10_000 },
        // O job concluído precisa durar o dia todo para o id dele ainda valer;
        // o que falhou sai logo, para o próximo reinício poder tentar de novo.
        removeOnComplete: { age: 2 * DAY_SECONDS },
        removeOnFail: true,
      },
    }),
  ],
  providers: [DemoResetScheduler, DemoResetProcessor],
})
export class DemoModule {}
