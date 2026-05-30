import { z } from 'zod';

export const CreateChannelSchema = z.object({
  classId: z.string().min(1),
  name: z.string().trim().min(1).max(50),
  type: z.enum(['TEXT', 'ANNOUNCEMENT', 'VOICE']).default('TEXT'),
});

export type CreateChannelInput = z.infer<typeof CreateChannelSchema>;
