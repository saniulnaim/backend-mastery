import type { z } from 'zod';

import type { AppSocket } from './types.js';

// Checks an incoming payload. On failure only the sender gets chat:error
// and the handler should stop (it gets undefined back).
export function validate<S extends z.ZodType>(
  socket: AppSocket,
  event: string,
  schema: S,
  payload: unknown,
): z.output<S> | undefined {
  const result = schema.safeParse(payload);

  if (!result.success) {
    // only the sender gets the error, not everyone else
    socket.emit('chat:error', {
      event,
      message: result.error.issues[0]?.message ?? 'Invalid payload',
    });
    return undefined;
  }

  return result.data;
}
