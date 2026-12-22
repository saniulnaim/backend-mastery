export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Anything that can send an email. Auth code depends on this, not on a provider. */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/**
 * Development mailer: prints the message and keeps it in memory, so tests (and
 * you, in the terminal) can read the verification or reset link. Swap it for a
 * real SMTP sender with `setMailer` without touching the auth code.
 */
export class DevMailer implements Mailer {
  readonly outbox: Email[] = [];

  constructor(private readonly log: boolean = true) {}

  async send(email: Email): Promise<void> {
    this.outbox.push(email);

    if (this.log) {
      console.log(`[mail] to=${email.to} subject="${email.subject}"\n${email.text}`);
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

let current: Mailer = new DevMailer(process.env.NODE_ENV !== 'test');

export function getMailer(): Mailer {
  return current;
}

export function setMailer(mailer: Mailer): void {
  current = mailer;
}
