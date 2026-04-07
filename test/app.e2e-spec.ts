import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { DocsIndexService } from '../src/docs/docs-index.service';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.GEMINI_API_KEY = 'test-key';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    const docsIndexService =
      moduleFixture.get<DocsIndexService>(DocsIndexService);
    docsIndexService.replaceIndex(
      [
        {
          id: '1',
          path: 'guide.md',
          content: 'To reset password, open settings and click reset password.',
        },
      ],
      'test-revision',
    );

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('runs full bot flow from start to escalation', async () => {
    await request(app.getHttpServer())
      .post('/bot/message')
      .send({ userId: 'u-e2e', text: '/start' })
      .expect(201)
      .expect((res) => {
        const body = res.body as { options?: string[] };
        expect(body.options).toEqual(['Uzbek', 'Russian', 'English', 'Kazakh']);
      });

    await request(app.getHttpServer())
      .post('/bot/message')
      .send({ userId: 'u-e2e', text: 'English' })
      .expect(201)
      .expect((res) => {
        const body = res.body as { text?: string };
        expect(body.text).toContain('What question do you want to ask?');
      });

    await request(app.getHttpServer())
      .post('/bot/message')
      .send({ userId: 'u-e2e', text: 'How do I reset password?' })
      .expect(201)
      .expect((res) => {
        const body = res.body as { text?: string; escalated?: boolean };
        expect(body.escalated).toBe(false);
        expect(body.text).toContain('[en]');
      });

    await request(app.getHttpServer())
      .post('/bot/message')
      .send({ userId: 'u-e2e', text: 'Question out of docs scope xyz' })
      .expect(201)
      .expect((res) => {
        const body = res.body as { text?: string; escalated?: boolean };
        expect(body.escalated).toBe(true);
        expect(body.text).toContain('I redirect you to support');
      });
  });

  afterEach(async () => {
    await app.close();
  });
});
