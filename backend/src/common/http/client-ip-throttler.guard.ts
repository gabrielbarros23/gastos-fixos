import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import type { Env } from '../../config/env.validation.js';

/**
 * Limite de requisições por visitante. Atrás do proxy de um deploy, `req.ip` é o
 * IP do proxy, e as 5 tentativas de login por minuto seriam divididas entre todo
 * mundo. CLIENT_IP_HEADER diz em qual header o proxy informa o IP real.
 */
@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  @Inject(ConfigService)
  private readonly config: ConfigService<Env, true>;

  protected override getTracker(req: Request): Promise<string> {
    const header = this.config.get('CLIENT_IP_HEADER', { infer: true });
    return super.getTracker({ ip: (header && req.get(header)) || req.ip });
  }
}
