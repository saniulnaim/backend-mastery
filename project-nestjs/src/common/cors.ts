/**
 * Which browser origins may call the API and open a socket.
 *
 * CORS_ORIGIN in .env, comma-separated:
 *   CORS_ORIGIN="http://localhost:4200,https://shop.example.com"
 * Without it, only the Angular dev server (http://localhost:4200) is allowed.
 * Read on every request, so tests can change it.
 */
export const DEFAULT_CORS_ORIGIN = 'http://localhost:4200';

export function allowedOrigins(): string[] {
  return (process.env.CORS_ORIGIN ?? DEFAULT_CORS_ORIGIN)
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/**
 * No Origin header means the caller is not a web page on another origin:
 * curl, Postman, server-side code, the tests' socket.io-client. CORS cannot
 * restrict those anyway (they can send any header they like), so let them through.
 */
export function isAllowedOrigin(origin: string | undefined): boolean {
  return origin === undefined || allowedOrigins().includes(origin);
}

type OriginCallback = (err: Error | null, allow?: boolean) => void;

/**
 * For app.enableCors() and the gateway's `cors` option (both use the `cors`
 * package). A blocked origin gets no Access-Control-Allow-Origin header, so the
 * browser refuses to hand the response to the page.
 */
export const corsOptions = {
  origin: (origin: string | undefined, callback: OriginCallback) =>
    callback(null, isAllowedOrigin(origin)),
};
