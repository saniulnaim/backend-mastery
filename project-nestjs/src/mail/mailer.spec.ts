import { DevMailer, Mailer } from './mailer.js';

describe('DevMailer', () => {
  const email = { to: 'a@example.com', subject: 'Hi', text: 'link: x' };

  it('keeps sent emails in the outbox and finds the last one per recipient', async () => {
    const mailer = new DevMailer();

    await mailer.send(email);
    await mailer.send({ ...email, text: 'link: y' });
    await mailer.send({ ...email, to: 'b@example.com' });

    expect(mailer.outbox).toHaveLength(3);
    expect(mailer.lastTo('a@example.com')?.text).toBe('link: y');
    expect(mailer.lastTo('nobody@example.com')).toBeUndefined();

    mailer.clear();
    expect(mailer.outbox).toHaveLength(0);
  });

  it('is a Mailer, so auth code can depend on the abstract class', () => {
    expect(new DevMailer()).toBeInstanceOf(Mailer);
  });
});
