import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureApp } from '../src/configure-app.js';
import type { NestExpressApplication } from '@nestjs/platform-express';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const instance =
      moduleFixture.createNestApplication<NestExpressApplication>();
    configureApp(instance);
    app = instance;
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  it('reports safe defaults in health', async () => {
    const response = await request(app.getHttpServer())
      .get('/health')
      .expect(200);
    expect(response.body.dryRun).toBe(true);
  });
  it('serves readiness and the generated OpenAPI document', async () => {
    await request(app.getHttpServer()).get('/ready').expect(200);
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);
    expect(response.body.paths['/sync/jobs']).toBeDefined();
  });
  it('protects administrative endpoints', async () => {
    await request(app.getHttpServer()).get('/sync/jobs').expect(401);
  });
  it('reports installation configuration without credentials', async () => {
    const response = await request(app.getHttpServer())
      .get('/sync/status')
      .set(
        'Authorization',
        'Bearer test-administration-key-at-least-32-characters',
      )
      .expect(200);
    expect(response.body.channels).toEqual([]);
    expect(JSON.stringify(response.body)).not.toContain('PASSWORD');
  });
  it('validates jobs through the same global pipe as production', async () => {
    await request(app.getHttpServer())
      .post('/sync/jobs')
      .set(
        'Authorization',
        'Bearer test-administration-key-at-least-32-characters',
      )
      .send({ channel: 'unknown', kind: 'inventory', key: 'test' })
      .expect(400);
  });

  afterEach(async () => {
    await app?.close();
  });
});
