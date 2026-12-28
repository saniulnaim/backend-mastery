import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A real HTTP server on a free port, standing in for a service. */
export const startService = async (handler: RequestListener) => {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    stop: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
};

/** Answers with what it received, so tests can see what the gateway sent. */
export const echo =
  (service: string): RequestListener =>
  async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        service,
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        forwardedFor: req.headers['x-forwarded-for'],
        body,
      }),
    );
  };
