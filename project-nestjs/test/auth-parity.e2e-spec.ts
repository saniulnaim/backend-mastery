import type { INestApplication } from '@nestjs/common';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { DevMailer, Mailer } from '../src/mail/mailer.js';
import { createTestApp } from './helpers.js';

/**
 * Replays the shared auth conversation (fixtures/auth-scenario.json). The same
 * file is replayed by project-express/src/tests/auth-parity.test.ts, so if both
 * pass, both projects give the same statuses and messages.
 */

interface Step {
  name: string;
  request?: {
    method: 'GET' | 'POST';
    path: string;
    token?: string;
    body?: object;
    rawBody?: string;
  };
  expect?: { status: number; body?: unknown };
  save?: Record<string, string>;
  mail?: { to: string; regex: string; saveAs: string };
}

const scenarioFile = new URL('./fixtures/auth-scenario.json', import.meta.url);
const scenarioText = readFileSync(scenarioFile, 'utf8');
const { steps } = JSON.parse(scenarioText) as { steps: Step[] };

/** Replaces {{name}} in every string, also inside objects. */
function fill<T>(value: T, vars: Record<string, string>): T {
  if (typeof value === 'string') {
    return value.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      const found = vars[key];
      if (found === undefined) throw new Error(`No saved value "${key}"`);
      return found;
    }) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, fill(v, vars)]),
    ) as T;
  }
  return value;
}

/** `expected` must be a subset of `actual`; "<string>" matches any non-empty string. */
function matches(actual: unknown, expected: unknown): boolean {
  if (expected === '<string>') return typeof actual === 'string' && actual.length > 0;
  if (expected && typeof expected === 'object') {
    return (
      !!actual &&
      typeof actual === 'object' &&
      Object.entries(expected).every(([k, v]) =>
        matches((actual as Record<string, unknown>)[k], v),
      )
    );
  }
  return actual === expected;
}

describe('Auth parity with Express (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    app = await createTestApp();
  });

  afterEach(async () => {
    await app.close();
  });

  it('answers the shared auth conversation step by step', async () => {
    const mailer = app.get(Mailer) as DevMailer;
    const vars: Record<string, string> = {};

    for (const step of steps) {
      if (step.mail) {
        const text = mailer.lastTo(step.mail.to)?.text ?? '';
        const found = new RegExp(step.mail.regex).exec(text)?.[1];
        expect(found, `${step.name}: no token in the email`).toBeTruthy();
        vars[step.mail.saveAs] = found!;
        continue;
      }

      const req = fill(step.request!, vars);
      let call = request(app.getHttpServer())[req.method === 'GET' ? 'get' : 'post'](
        req.path,
      );
      if (req.token) call = call.set('Authorization', `Bearer ${req.token}`);
      if (req.rawBody !== undefined) {
        call = call.set('Content-Type', 'application/json').send(req.rawBody);
      } else if (req.body) {
        call = call.send(req.body);
      }
      const res = await call;

      expect(res.status, `${step.name}: status (body ${JSON.stringify(res.body)})`).toBe(
        step.expect!.status,
      );
      if (step.expect!.body !== undefined) {
        expect(
          matches(res.body, step.expect!.body),
          `${step.name}: body ${JSON.stringify(res.body)} does not match ${JSON.stringify(step.expect!.body)}`,
        ).toBe(true);
      }
      for (const [name, path] of Object.entries(step.save ?? {})) {
        vars[name] = (res.body as Record<string, string>)[path]!;
      }
    }
  });

  // The two projects are separate repositories: this catches the copies drifting apart.
  const expressCopy = fileURLToPath(
    new URL('../../project-express/src/tests/fixtures/auth-scenario.json', import.meta.url),
  );

  it.skipIf(!existsSync(expressCopy))('uses the same scenario file as Express', () => {
    expect(readFileSync(expressCopy, 'utf8').replace(/\r\n/g, '\n')).toBe(
      scenarioText.replace(/\r\n/g, '\n'),
    );
  });
});
