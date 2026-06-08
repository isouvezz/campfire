import { describe, it, expect } from 'vitest';
import { SendMessageSchema } from './message';

describe('SendMessageSchema replyToId', () => {
  it('replyToId 없이 유효', () => {
    expect(SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕' }).success).toBe(true);
  });
  it('replyToId(uuid) 허용', () => {
    expect(SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' }).success).toBe(true);
  });
  it('replyToId 빈문자열 거부', () => {
    expect(SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕', replyToId: '' }).success).toBe(false);
  });
});
