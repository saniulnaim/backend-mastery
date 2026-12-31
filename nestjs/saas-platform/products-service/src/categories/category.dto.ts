import { z } from 'zod';
import { text } from '../common/validation.js';

export const categorySchema = z.strictObject({
  name: text().min(1).max(60),
});
export type CategoryDto = z.output<typeof categorySchema>;
