import { readdirSync } from 'node:fs';
import type { PrismaClient } from '../generated/prisma/client.js';

/** Nomes das migrations da pasta que ainda não foram aplicadas no banco. */
export async function pendingMigrations(
  prisma: PrismaClient,
  dir = 'prisma/migrations',
): Promise<string[]> {
  // finished_at fica nulo quando a migration falhou no meio.
  const applied = await prisma.$queryRaw<{ name: string }[]>`
    SELECT migration_name AS name
    FROM _prisma_migrations
    WHERE finished_at IS NOT NULL
  `;
  const appliedNames = new Set(applied.map(({ name }) => name));

  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !appliedNames.has(entry.name))
    .map((entry) => entry.name);
}
