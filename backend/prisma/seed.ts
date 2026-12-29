/** Cria (ou recria) a conta demo no banco local: `npm run db:seed`. */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  DEMO_EMAIL,
  DEMO_PASSWORD,
  resetDemoAccount,
} from '../src/demo/demo-account.js';
import { todayIn } from '../src/domain/calendar-date.js';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

try {
  const today = todayIn(process.env.APP_TIMEZONE ?? 'America/Sao_Paulo');
  await resetDemoAccount(prisma, today, 12);
  console.log(`Seed concluído: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
} finally {
  await prisma.$disconnect();
}
