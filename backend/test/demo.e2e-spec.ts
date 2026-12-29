import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DEMO_EMAIL, DEMO_PASSWORD } from '../src/demo/demo-account.js';
import { DemoResetProcessor } from '../src/demo/demo-reset.js';
import { addDays, todayIn } from '../src/domain/calendar-date.js';
import {
  authHeader,
  categoryIdsByName,
  createExpense,
  createTestApp,
  getRefreshCookie,
  registerUser,
  resetDatabase,
  type TestContext,
} from './utils/test-app.js';

// Precisa valer antes do import do AppModule, que decide se carrega o DemoModule.
vi.hoisted(() => {
  process.env.DEMO_MODE = 'true';
});

const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

describe('Modo demo (e2e)', () => {
  let ctx: TestContext;

  const api = () => request(ctx.app.getHttpServer());
  const resetDemo = () => ctx.app.get(DemoResetProcessor).process();
  const loginAsDemo = () =>
    api()
      .post('/api/auth/login')
      .send({ email: DEMO_EMAIL, password: DEMO_PASSWORD })
      .expect(200);

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it('desfaz o que os visitantes mudaram, sem derrubar quem está logado', async () => {
    await resetDemo();
    const session = await loginAsDemo();
    const headers = { Authorization: `Bearer ${session.body.accessToken}` };
    const expenses = () => api().get('/api/expenses').set(headers).expect(200);
    const original = (await expenses()).body;

    // Um visitante bagunça a conta
    await api().patch('/api/users/me').set(headers).send({ name: 'Xpto' });
    await api().post('/api/categories').set(headers).send({
      name: 'Lixo',
      color: '#000000',
    });
    for (const { id } of original) {
      await api().delete(`/api/expenses/${id}`).set(headers).expect(204);
    }
    expect((await expenses()).body).toHaveLength(0);

    await resetDemo();

    // Mesmo access token e mesmo cookie de antes: a sessão continua valendo
    const me = await api().get('/api/users/me').set(headers).expect(200);
    expect(me.body.name).toBe('Usuário Demo');
    await api()
      .post('/api/auth/refresh')
      .set('Cookie', getRefreshCookie(session))
      .expect(200);

    const names = (list: { name: string }[]) => list.map((e) => e.name).sort();
    expect(names((await expenses()).body)).toEqual(names(original));
    const categories = await api().get('/api/categories').set(headers);
    expect(names(categories.body)).not.toContain('Lixo');
  });

  it('não mexe nas contas dos outros usuários', async () => {
    const user = await registerUser(ctx.app);
    const { Streaming } = await categoryIdsByName(ctx.app, user);
    await createExpense(ctx.app, user, {
      name: 'Netflix',
      categoryId: Streaming,
      amountCents: 5590,
      startDate: '2026-01-10',
    });

    await resetDemo();

    const res = await api().get('/api/expenses').set(authHeader(user));
    expect(res.body).toHaveLength(1);
  });

  it('processa os lembretes, mas não envia nenhum e-mail', async () => {
    const user = await registerUser(ctx.app, {
      email: `demo-${randomUUID()}@test.com`,
    });
    const { Streaming } = await categoryIdsByName(ctx.app, user);
    await createExpense(ctx.app, user, {
      name: 'Netflix',
      categoryId: Streaming,
      amountCents: 5590,
      startDate: addDays(todayIn('America/Sao_Paulo'), 1),
    });

    const res = await api()
      .post('/api/reminders/run')
      .set(authHeader(user))
      .expect(202);
    expect(res.body).toEqual({ queued: 1 });

    // O lembrete passou pela fila até o fim...
    await vi.waitFor(
      async () => {
        const log = await ctx.prisma.reminderLog.findFirstOrThrow();
        expect(log.status).toBe('SENT');
      },
      { timeout: 10_000, interval: 100 },
    );
    // ...mas nada chegou ao servidor de e-mail.
    const query = encodeURIComponent(`to:"${user.email}"`);
    const inbox = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
    expect(((await inbox.json()) as { messages: [] }).messages).toEqual([]);
  });
});
