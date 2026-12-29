import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Request } from 'express';
import { ClientIpThrottlerGuard } from './client-ip-throttler.guard.js';

class ExposedGuard extends ClientIpThrottlerGuard {
  track(req: Partial<Request>): Promise<string> {
    return this.getTracker(req as Request);
  }
}

async function guardWith(clientIpHeader?: string): Promise<ExposedGuard> {
  const moduleRef = await Test.createTestingModule({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 5 }])],
    providers: [
      ExposedGuard,
      { provide: ConfigService, useValue: { get: () => clientIpHeader } },
    ],
  }).compile();
  return moduleRef.get(ExposedGuard);
}

/** Requisição que chegou pelo proxy (10.0.0.1), com os headers informados. */
const viaProxy = (headers: Record<string, string>): Partial<Request> => ({
  ip: '10.0.0.1',
  get: ((name: string) => headers[name]) as Request['get'],
});

describe('ClientIpThrottlerGuard', () => {
  it('conta cada visitante pelo IP que o proxy informa', async () => {
    const guard = await guardWith('cf-connecting-ip');

    const ana = viaProxy({ 'cf-connecting-ip': '203.0.113.7' });
    const bia = viaProxy({ 'cf-connecting-ip': '198.51.100.4' });

    expect(await guard.track(ana)).toBe('203.0.113.7');
    expect(await guard.track(bia)).toBe('198.51.100.4');
  });

  it('usa o IP da conexão se o header não vier', async () => {
    const guard = await guardWith('cf-connecting-ip');
    expect(await guard.track(viaProxy({}))).toBe('10.0.0.1');
  });

  it('ignora o header se CLIENT_IP_HEADER não foi configurado', async () => {
    const guard = await guardWith(undefined);
    const forged = viaProxy({ 'cf-connecting-ip': '203.0.113.7' });
    expect(await guard.track(forged)).toBe('10.0.0.1');
  });
});
