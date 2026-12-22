import { Injectable, Logger } from '@nestjs/common';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/**
 * Anything that can send an email. It is an abstract class (not an interface)
 * because Nest needs a real value to use as the injection token: auth code asks
 * for `Mailer` and never knows which implementation it gets.
 */
export abstract class Mailer {
  abstract send(email: Email): Promise<void>;
}

/**
 * Development mailer: logs the message and keeps it in memory, so tests (and you,
 * in the terminal) can read the verification or reset token. Replace it with a
 * real SMTP sender by changing one line in `MailModule`.
 */
@Injectable()
export class DevMailer extends Mailer {
  readonly outbox: Email[] = [];
  private readonly logger = new Logger('Mail');

  async send(email: Email): Promise<void> {
    this.outbox.push(email);

    if (process.env.NODE_ENV !== 'test') {
      this.logger.log(`to=${email.to} subject="${email.subject}"\n${email.text}`);
    }
  }

  /** The most recent email sent to `to`, if any. */
  lastTo(to: string): Email | undefined {
    return this.outbox.findLast((email) => email.to === to);
  }

  clear(): void {
    this.outbox.length = 0;
  }
}
