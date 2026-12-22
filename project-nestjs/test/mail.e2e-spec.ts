import { Injectable } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../src/app.module.js';
import { DevMailer, Mailer, type Email } from '../src/mail/mailer.js';
import { createTestApp } from './helpers.js';

describe('Mailer provider (e2e)', () => {
  it('is the DevMailer by default, so tests can read the outbox', async () => {
    const app = await createTestApp();

    try {
      const mailer = app.get(Mailer);
      expect(mailer).toBeInstanceOf(DevMailer);

      await mailer.send({ to: 'a@example.com', subject: 's', text: 't' });
      expect((mailer as DevMailer).lastTo('a@example.com')?.subject).toBe('s');
    } finally {
      await app.close();
    }
  });

  it('can be replaced without touching the code that uses it', async () => {
    @Injectable()
    class FailingMailer extends Mailer {
      sent: Email[] = [];
      async send(email: Email): Promise<void> {
        this.sent.push(email);
        throw new Error('smtp down');
      }
    }

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(Mailer)
      .useClass(FailingMailer)
      .compile();
    const app = moduleRef.createNestApplication();
    await app.init();

    try {
      const mailer = app.get(Mailer);
      expect(mailer).toBeInstanceOf(FailingMailer);
      await expect(mailer.send({ to: 'a@example.com', subject: 's', text: 't' })).rejects.toThrow(
        'smtp down',
      );
    } finally {
      await app.close();
    }
  });
});
