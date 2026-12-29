import type { ErrorRequestHandler } from 'express';

// Only bugs in the gateway itself end up here. A service's own error responses
// are passed on as they are, and proxy.ts answers when a service can't be reached.
export const errorHandler: ErrorRequestHandler = (err, _req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  console.error(err?.stack ?? err);

  res.status(500).json({
    message: 'Internal server error',
  });
};
