import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { join, resolve } from 'node:path';

/** Caminhos que nunca são telas do frontend: rotas da API e arquivos do build. */
const NOT_A_PAGE = /^\/(api|assets)(\/|$)/;

/**
 * Faz a própria API entregar o build do frontend. Com tudo na mesma origem, o
 * cookie do refresh token (SameSite=Strict) funciona sem CORS, como já acontece
 * em desenvolvimento com o proxy do Vite.
 */
export function serveFrontend(app: NestExpressApplication, dir: string): void {
  const root = resolve(dir);

  // O nome dos arquivos de /assets tem um hash do conteúdo: se o arquivo muda, o
  // nome muda, então o navegador pode guardá-los sem perguntar de novo.
  app.useStaticAssets(join(root, 'assets'), {
    prefix: '/assets',
    immutable: true,
    maxAge: '1y',
  });
  app.useStaticAssets(root);

  // Telas do React Router (/resumo, /gastos...) não são arquivos: recebem o
  // index.html, e o roteamento acontece no navegador.
  app.use((req: Request, res: Response, next: NextFunction) => {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (!isRead || NOT_A_PAGE.test(req.path)) return next();
    res.sendFile('index.html', { root });
  });
}
