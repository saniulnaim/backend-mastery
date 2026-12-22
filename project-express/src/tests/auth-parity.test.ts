import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import app from '../app';
import { DevMailer, setMailer } from '../lib/mailer';
import prisma from '../lib/prisma';

/**
 * Replays the shared auth conversation (fixtures/auth-scenario.json). The same
 * file is replayed by project-nestjs/test/auth-parity.e2e-spec.ts, so if both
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
const { steps } = JSON.parse(readFileSync(scenarioFile, 'utf8')) as { steps: Step[] };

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

let mailer: DevMailer;

beforeEach(async () => {
  await prisma.user.deleteMany(); // tokens are deleted with their user
  mailer = new DevMailer(false);
  setMailer(mailer);
});
afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe('Auth parity with NestJS', () => {
  it('answers the shared auth conversation step by step', async () => {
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
      let call = request(app)[req.method === 'GET' ? 'get' : 'post'](req.path);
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
});
