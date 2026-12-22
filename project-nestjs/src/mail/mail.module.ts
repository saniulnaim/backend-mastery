import { Module } from '@nestjs/common';
import { DevMailer, Mailer } from './mailer.js';

@Module({
  // swap `DevMailer` for an SMTP implementation here; nothing else changes
  providers: [{ provide: Mailer, useClass: DevMailer }],
  exports: [Mailer],
})
export class MailModule {}
