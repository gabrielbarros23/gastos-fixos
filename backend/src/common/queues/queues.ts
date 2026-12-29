import { Logger } from '@nestjs/common';
import type { Queue } from 'bullmq';

/** Filas da aplicação (BullMQ). Uma fila por tipo de trabalho. */
export const QUEUES = {
  /** Varredura diária que descobre quais lembretes enviar. */
  reminders: 'reminders',
  /** Envio de cada e-mail (com retry e limite de vazão próprios). */
  emails: 'emails',
  /** Tarefas de manutenção (ex.: limpar refresh tokens expirados). */
  maintenance: 'maintenance',
  /** Recriação da conta demo (só existe com DEMO_MODE=true). */
  demo: 'demo',
} as const;

const logger = new Logger('Queues');

/**
 * Registra (ou atualiza) um job recorrente. `upsertJobScheduler` é
 * idempotente: reiniciar a API ou subir várias instâncias não cria
 * agendamentos duplicados, porque o agendador fica no Redis, identificado
 * pelo id. (Um `@Cron` em memória rodaria uma vez em CADA instância.)
 *
 * Um Redis sem persistência (como o gratuito do deploy) esquece os agendamentos
 * quando reinicia, então eles são registrados de novo a cada reconexão.
 */
export async function scheduleRecurringJob(
  queue: Queue,
  schedulerId: string,
  cron: { pattern: string; tz: string },
  jobName: string,
): Promise<void> {
  const schedule = () =>
    queue.upsertJobScheduler(schedulerId, cron, { name: jobName });

  await schedule();
  queue.getBackend().on('ready', () => {
    schedule().catch((error: Error) =>
      logger.warn(`Falha ao reagendar "${schedulerId}": ${error.message}`),
    );
  });
}
