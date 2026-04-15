import { z } from 'zod';

const plusOneE164 = z.string().regex(/^\+1\d{10}$/, 'Must be E.164 +1 format');

export const callRequestSchema = z.object({
  destination: plusOneE164,
  from: plusOneE164,
  voice: z.string().min(1),
  objective: z.string().trim().min(1, 'objective must be non-empty').max(500),
  prompt: z.string().trim().min(1).optional(),
  disclosure: z.boolean(),
  transcript: z.boolean(),
  recording: z.boolean(),
  max_duration_seconds: z.number().int().min(30).max(7200),
  greeting_timeout_seconds: z.number().min(0).max(5),
  post_turn_silence_seconds: z.number().int().min(1).max(15),
  caption_mode: z.enum(['off', 'final', 'partial']),
});

export type CallRequest = z.infer<typeof callRequestSchema>;
