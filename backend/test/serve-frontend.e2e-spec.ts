import request from 'supertest';
import { createTestApp, type TestContext } from './utils/test-app.js';

// Um "build" mínimo do frontend. A variável precisa valer antes do import do AppModule.
await vi.hoisted(async () => {
  const { mkdirSync, mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(`${tmpdir()}/gastos-frontend-`);
  mkdirSync(`${dir}/assets`);
  writeFileSync(`${dir}/index.html`, '<div id="root"></div>');
  writeFileSync(`${dir}/assets/index-abc123.js`, 'console.log("app")');
  process.env.FRONTEND_DIR = dir;
});

describe('Frontend servido pela API (e2e)', () => {
  let ctx: TestContext;
  const get = (path: string) => request(ctx.app.getHttpServer()).get(path);

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  it.each(['/', '/login', '/resumo?mes=2026-12'])(
    'entrega o index.html em %s',
    async (path) => {
      const res = await get(path).expect(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.text).toContain('<div id="root">');
    },
  );

  it('deixa o navegador guardar os arquivos com hash no nome', async () => {
    const res = await get('/assets/index-abc123.js').expect(200);
    expect(res.headers['content-type']).toContain('javascript');
    expect(res.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
  });

  it('um arquivo que não existe dá 404, em vez do index.html', async () => {
    const res = await get('/assets/nao-existe.js').expect(404);
    expect(res.text).not.toContain('<div id="root">');
  });

  it('não atrapalha a API, nem o formato de erro dela', async () => {
    await get('/api/health').expect(200, { status: 'ok' });

    const res = await get('/api/nao-existe').expect(404);
    expect(res.body).toMatchObject({
      statusCode: 404,
      path: '/api/nao-existe',
    });
  });
});
