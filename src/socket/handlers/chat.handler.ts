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
//   io.to(room).emit(...)       -> everyone in one room (see room.handler.ts)
export function registerChatHandlers(io: AppServer, socket: AppSocket): void {
  const { user } = socket.data;

  // A client sends a chat message -> everyone in the sender's room (sender too) gets it.
  // The sender also receives it so it gets the server's id and timestamp.
  socket.on('message:send', (payload) => {
    const data = validate(socket, 'message:send', sendMessageSchema, payload);
    if (!data) return;

    const message: ChatMessage = {
      id: randomUUID(),
      text: data.text,
      userId: user.id,
      room: socket.data.room,
      sentAt: new Date().toISOString(),
    };

    io.to(socket.data.room).emit('message:new', message);
  });

  // "X is typing..." -> everyone else in the room. The typer doesn't need to see it.
  socket.on('typing', (payload) => {
    const data = validate(socket, 'typing', typingSchema, payload);
    if (!data) return;

    socket.to(socket.data.room).emit('typing', { userId: user.id, isTyping: data.isTyping });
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
