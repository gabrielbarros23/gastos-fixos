import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { pendingMigrations } from '../src/prisma/pending-migrations.js';

describe('Migrations pendentes (e2e)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
  });

  afterAll(() => prisma.$disconnect());

  it('não acusa nada quando o banco está em dia', async () => {
    // O global-setup já aplicou todas as migrations no banco de teste.
    expect(await pendingMigrations(prisma)).toEqual([]);
  });

  it('acusa a migration que só existe na pasta', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrations-'));
    try {
      cpSync('prisma/migrations', dir, { recursive: true });
      mkdirSync(join(dir, '20990101000000_nova'));

      expect(await pendingMigrations(prisma, dir)).toEqual([
        '20990101000000_nova',
      ]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
