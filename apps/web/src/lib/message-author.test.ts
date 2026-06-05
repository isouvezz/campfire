import { describe, it, expect } from 'vitest';
import { serializeMessageAuthor, type MessageAuthorUser } from './message-author';

const user = (over: Partial<MessageAuthorUser> = {}): MessageAuthorUser => ({
  id: 'u-1', name: '심재헌', avatarUrl: null, globalRole: 'USER', ...over,
});

describe('serializeMessageAuthor', () => {
  it('roleMap에 있는 작성자는 그 클래스 역할을 userRole로 반환', () => {
    const map = new Map([['u-1', 'INSTRUCTOR']]);
    expect(serializeMessageAuthor(user(), map)).toEqual({
      userId: 'u-1', userName: '심재헌', userAvatarUrl: null, userRole: 'INSTRUCTOR', isBot: false,
    });
  });

  it('roleMap에 없는 작성자는 userRole=null (드리프트 방지 — 필드 항상 존재)', () => {
    expect(serializeMessageAuthor(user({ id: 'u-9' }), new Map()).userRole).toBeNull();
  });

  it('globalRole=BOT이면 isBot=true', () => {
    expect(serializeMessageAuthor(user({ globalRole: 'BOT' }), new Map()).isBot).toBe(true);
  });

  it('globalRole이 BOT이 아니면 isBot=false', () => {
    expect(serializeMessageAuthor(user({ globalRole: 'ADMIN' }), new Map()).isBot).toBe(false);
  });

  it('avatarUrl·이름을 그대로 전달', () => {
    const r = serializeMessageAuthor(user({ name: '관리자', avatarUrl: 'https://x/a.png' }), new Map([['u-1', 'MANAGER']]));
    expect(r).toMatchObject({ userName: '관리자', userAvatarUrl: 'https://x/a.png', userRole: 'MANAGER' });
  });
});
