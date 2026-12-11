import { z } from 'zod';

export const chatRequestSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  user_id: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/)
    .refine((v) => !/^\d+$/.test(v), 'user_id must not be only digits'),
});

export type ChatRequest = z.infer<typeof chatRequestSchema>;
