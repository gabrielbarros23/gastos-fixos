/**
 * Prepara o banco antes de a API subir no contêiner: `node dist/migrate`.
 *
 * Faz o mesmo que `prisma migrate deploy`, mas só abre o CLI se houver migration nova.
 * No plano gratuito ele leva uns 20 s para abrir, e isso se repetiria toda vez que o
 * serviço acorda.
 */
import { spawnSync } from 'node:child_process';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import { pendingMigrations } from './prisma/pending-migrations.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

let upToDate = false;
try {
  upToDate = (await pendingMigrations(prisma)).length === 0;
} catch {
  // Banco novo, sem a tabela de controle, ou fora do ar: o CLI resolve ou mostra o erro.
} finally {
  await prisma.$disconnect();
}

if (!upToDate) {
  const { status } = spawnSync(
    'node_modules/.bin/prisma',
    ['migrate', 'deploy'],
    { stdio: 'inherit' },
  );
  process.exitCode = status ?? 1;
}
