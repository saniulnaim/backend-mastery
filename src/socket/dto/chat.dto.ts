import { z } from 'zod';

export const MESSAGE_MAX_LENGTH = 1000;

export const sendMessageSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(MESSAGE_MAX_LENGTH),
});

// Room names: "general", "tech", "game-night". Lowercase, so "Tech" and "tech" are the same room.
export const joinRoomSchema = z.strictObject({
  room: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9-]{1,30}$/,
      'Room name must be 1-30 letters, numbers or dashes',
    ),
});

export const typingSchema = z.strictObject({
  isTyping: z.boolean(),
});

export type SendMessageDto = z.infer<typeof sendMessageSchema>;
export type JoinRoomDto = z.infer<typeof joinRoomSchema>;
export type TypingDto = z.infer<typeof typingSchema>;
