import { z } from 'zod';

const serviceUrl = z.url({ protocol: /^https?$/ });

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3010),
  AUTH_SERVICE_URL: serviceUrl.default('http://localhost:3011'),
  PRODUCTS_SERVICE_URL: serviceUrl.default('http://localhost:3012'),
  PROXY_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  // Comma-separated, like CORS_ORIGIN in project-express.
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:4200')
    .transform((value) =>
      value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  // Requests per IP in 15 minutes.
  RATE_LIMIT: z.coerce.number().int().positive().default(300),
  AUTH_RATE_LIMIT: z.coerce.number().int().positive().default(20),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
});

export type Config = z.infer<typeof schema>;

// Throws on a bad value, so a typo in a service URL stops the gateway at
// startup instead of showing up as a 502 on the first request.
export const loadConfig = (env: NodeJS.ProcessEnv): Config => {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid gateway settings:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
};
