import type { RequestHandler } from 'express';

const TIMEOUT_MS = 3000;

const isHealthy = async (baseUrl: string) => {
  try {
    const res = await fetch(new URL('/health', baseUrl), {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
};

/** 200 if every service answers its own /health with 200, otherwise 503. */
export const health =
  (services: Record<string, string>): RequestHandler =>
  async (_req, res) => {
    const results = await Promise.all(
      Object.entries(services).map(
        async ([name, url]) => [name, (await isHealthy(url)) ? 'ok' : 'unavailable'] as const,
      ),
    );
    const allOk = results.every(([, status]) => status === 'ok');

    res.status(allOk ? 200 : 503).json({
      status: allOk ? 'ok' : 'error',
      service: 'gateway',
      services: Object.fromEntries(results),
    });
  };
