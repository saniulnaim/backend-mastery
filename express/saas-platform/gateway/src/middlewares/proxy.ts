import type { Request, Response } from 'express';
import { createProxyMiddleware } from 'http-proxy-middleware';

interface ProxyOptions {
  service: string;
  target: string;
  /** Paths this service owns: '/auth' covers /auth and everything under /auth/. */
  prefixes: string[];
  timeoutMs: number;
}

const timeoutError = () => Object.assign(new Error('No response in time'), { code: 'ETIMEDOUT' });

/**
 * Forwards requests under `prefixes` to one service, path unchanged, and lets
 * the rest through. The body is streamed, so this must run without
 * express.json() in front of it: a body that was already read can't be sent on.
 */
export const proxyTo = ({ service, target, prefixes, timeoutMs }: ProxyOptions) =>
  createProxyMiddleware<Request, Response>({
    target,
    // Send the service's own host name, which hosting platforms route by.
    changeOrigin: true,
    pathFilter: (pathname) =>
      prefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)),
    // Drops a response that stalls halfway.
    proxyTimeout: timeoutMs,
    on: {
      // proxyTimeout alone doesn't cover connecting, and looks the same as a
      // crashed service. This timer covers everything until the response starts.
      proxyReq: (proxyReq) => {
        const timer = setTimeout(() => proxyReq.destroy(timeoutError()), timeoutMs);
        proxyReq.once('response', () => clearTimeout(timer));
        proxyReq.once('close', () => clearTimeout(timer));
      },
      // helmet removes this header from the gateway's own responses only.
      proxyRes: (proxyRes) => {
        delete proxyRes.headers['x-powered-by'];
      },
      // Replaces the library's plain-text error response. It has to answer
      // here: a failed forward is not passed to Express's error handler.
      error: (err, req, res) => {
        // The cause goes to the log, not to the client.
        console.error(`${service}: ${req.method} ${req.path} failed:`, err);

        // A bare socket (WebSocket upgrades, unused here) or a half-sent response.
        if (!('status' in res) || res.headersSent) return;

        if ((err as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
          res.status(504).json({ message: `${service} took too long to respond` });
        } else {
          res.status(502).json({ message: `${service} is unavailable` });
        }
      },
    },
  });
