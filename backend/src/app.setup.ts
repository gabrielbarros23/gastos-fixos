import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter.js';
import { serveFrontend } from './common/http/serve-frontend.js';
import { createValidationPipe } from './common/http/validation.pipe.js';
import type { Env } from './config/env.validation.js';

/**
 * Configuração global da aplicação. Fica separada do main.ts para que os
 * testes e2e sobam a API exatamente como em produção.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  app.setGlobalPrefix('api');

  const frontendDir = config.get('FRONTEND_DIR', { infer: true });
  if (frontendDir) {
    serveFrontend(app as NestExpressApplication, frontendDir);
  } else {
    // Frontend em outra origem: precisa de CORS.
    app.enableCors({
      origin: config.get('CORS_ORIGIN', { infer: true }),
      credentials: true, // permite o envio do cookie de refresh
    });
  }

  app.use(cookieParser());
  app.useGlobalPipes(createValidationPipe());
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
