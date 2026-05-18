import { describe, it, expect } from 'vitest';
import { tabFromPathname } from '../tab-from-pathname';

describe('tabFromPathname', () => {
  it('chat 경로', () => {
    expect(tabFromPathname('/c/c1/chat')).toBe('chat');
    expect(tabFromPathname('/c/c1/chat/ch-1')).toBe('chat');
  });

  it('dm은 chat 탭으로 취급', () => {
    expect(tabFromPathname('/c/c1/dm/d1')).toBe('chat');
  });

  it('기타 탭 직접 매핑', () => {
    for (const t of ['lounge', 'video', 'attendance', 'quiz', 'lab', 'til', 'ca']) {
      expect(tabFromPathname(`/c/c1/${t}`)).toBe(t);
    }
  });

  it('legacy /channels 경로 → chat', () => {
    expect(tabFromPathname('/channels/c1/ch-1')).toBe('chat');
  });

  it('legacy /dm 경로 → chat', () => {
    expect(tabFromPathname('/dm/d1')).toBe('chat');
  });

  it('알 수 없는 경로 → chat 디폴트', () => {
    expect(tabFromPathname('/')).toBe('chat');
    expect(tabFromPathname('/c/c1/unknown')).toBe('chat');
    expect(tabFromPathname('/c/c1')).toBe('chat');  // classId only, no tab segment
  });
});
