import { randomUUID } from 'node:crypto';
import type { z } from 'zod';

import { sendMessageSchema, typingSchema } from '../../validations/chat.validation.js';
import type { ChatMessage } from '../events.js';
import type { AppServer, AppSocket } from '../types.js';

// Listening = socket.on(event, handler)  -> runs when THIS client emits `event`
// Emitting  = three ways, depending on who should receive it:
//   socket.emit(...)            -> only this client
//   socket.broadcast.emit(...)  -> everyone EXCEPT this client
//   io.emit(...)                -> everyone, this client included
export function registerChatHandlers(io: AppServer, socket: AppSocket): void {
  const { user } = socket.data;

  // A client sends a chat message -> everyone (sender too) gets it.
  // The sender also receives it so it gets the server's id and timestamp.
  socket.on('message:send', (payload) => {
    const data = validate(socket, 'message:send', sendMessageSchema, payload);
    if (!data) return;

    const message: ChatMessage = {
      id: randomUUID(),
      text: data.text,
      userId: user.id,
      sentAt: new Date().toISOString(),
    };

    io.emit('message:new', message);
  });

  // "X is typing..." -> everyone else. The typer doesn't need to see it.
  socket.on('typing', (payload) => {
    const data = validate(socket, 'typing', typingSchema, payload);
    if (!data) return;

    socket.broadcast.emit('typing', { userId: user.id, isTyping: data.isTyping });
  });
}

function validate<S extends z.ZodType>(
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
