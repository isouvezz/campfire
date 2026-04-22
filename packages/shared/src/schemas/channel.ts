import { z } from 'zod';

export const CreateChannelSchema = z.object({
  classId: z.string().uuid(),
  name: z.string().min(1).max(50),
  type: z.enum(['TEXT', 'ANNOUNCEMENT']).default('TEXT'),
});

export type CreateChannelInput = z.infer<typeof CreateChannelSchema>;
