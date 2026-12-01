import type { INestApplication, Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';
import { type SetupAppOptions, setupApp } from '../../src/index.js';

/**
 * A whole service, as main.ts starts it but without listening on a port:
 * its AppModule, configured by `env` (for example the TYPEORM_* and
 * KAFKA_BROKERS of the test's containers), behind setupApp(). Call it in
 * beforeAll, then `await app.close()` and `vi.unstubAllEnvs()` in afterAll.
 */
export async function startTestApp(
  appModule: Type,
  apiDocs: SetupAppOptions,
  env: Readonly<Record<string, string>>,
): Promise<INestApplication<App>> {
  for (const [name, value] of Object.entries(env)) {
    vi.stubEnv(name, value);
  }
  const moduleRef = await Test.createTestingModule({
    imports: [appModule],
  }).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>({
    bufferLogs: true,
  });
  setupApp(app, apiDocs);
  // Runs every OnApplicationBootstrap hook: the Kafka consumers join their groups here.
  await app.init();
  return app;
}
