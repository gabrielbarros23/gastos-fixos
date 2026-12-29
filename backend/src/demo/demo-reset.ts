import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue } from 'bullmq';
import { Clock } from '../common/clock/clock.service.js';
import { QUEUES, scheduleRecurringJob } from '../common/queues/queues.js';
import { NodeEnv, type Env } from '../config/env.validation.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { resetDemoAccount } from './demo-account.js';

const DEMO_RESET_JOB = 'reset-demo-account';

/**
 * Agenda a recriação diária da conta demo (4h da manhã). Ela desfaz o que os
 * visitantes mudaram e mantém os pagamentos em dia: com dados parados, depois
 * de um mês tudo apareceria atrasado.
 */
@Injectable()
export class DemoResetScheduler implements OnApplicationBootstrap {
  constructor(
    @InjectQueue(QUEUES.demo) private readonly queue: Queue,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get('NODE_ENV', { infer: true }) === NodeEnv.Test) return;
    await scheduleRecurringJob(
      this.queue,
      'daily-demo-reset',
      {
        pattern: '0 4 * * *',
        tz: this.config.get('APP_TIMEZONE', { infer: true }),
      },
      DEMO_RESET_JOB,
    );
    // Também ao subir: cria a conta no primeiro deploy e cobre os dias em que o
    // servidor estava dormindo às 4h. O id com a data evita refazer tudo a cada
    // reinício no mesmo dia.
    await this.queue.add(
      DEMO_RESET_JOB,
      {},
      { jobId: `startup_${this.clock.today()}` },
    );
  }
}

@Processor(QUEUES.demo)
export class DemoResetProcessor extends WorkerHost {
  private readonly logger = new Logger(DemoResetProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly config: ConfigService<Env, true>,
  ) {
    super();
  }

  async process(): Promise<void> {
    await resetDemoAccount(
      this.prisma,
      this.clock.today(),
      this.config.get('BCRYPT_SALT_ROUNDS', { infer: true }),
    );
    this.logger.log('Conta demo recriada');
  }
}
