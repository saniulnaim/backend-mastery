import { z } from 'zod';

export const MESSAGE_MAX_LENGTH = 1000;

export const sendMessageSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1, 'Message cannot be empty')
    .max(MESSAGE_MAX_LENGTH),
});

export const typingSchema = z.strictObject({
  isTyping: z.boolean(),
});

export type SendMessageDto = z.infer<typeof sendMessageSchema>;
export type TypingDto = z.infer<typeof typingSchema>;
