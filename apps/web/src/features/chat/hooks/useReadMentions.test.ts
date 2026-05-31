// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useReadMentions, mentionKey } from './useReadMentions';

describe('mentionKey', () => {
  it('그룹은 notificationId, 사용자는 message id 기반', () => {
    expect(mentionKey({ kind: 'group', id: 'msg-1', notificationId: 'noti-1' })).toBe('g:noti-1');
    expect(mentionKey({ kind: 'group', id: 'msg-1' })).toBe('g:msg-1'); // notificationId 없으면 id 폴백
    expect(mentionKey({ kind: 'user', id: 'msg-2' })).toBe('u:msg-2');
  });
});

describe('useReadMentions', () => {
  beforeEach(() => window.localStorage.clear());

  it('markRead 후 isRead가 true, localStorage에 영속', () => {
    const { result } = renderHook(() => useReadMentions());
    expect(result.current.isRead('u:msg-1')).toBe(false);

    act(() => { result.current.markRead(['u:msg-1', 'g:noti-1']); });

    expect(result.current.isRead('u:msg-1')).toBe(true);
    expect(result.current.isRead('g:noti-1')).toBe(true);
    expect(result.current.isRead('u:other')).toBe(false);

    // 새 마운트(다른 패널 열기)에서도 유지
    const remount = renderHook(() => useReadMentions());
    expect(remount.result.current.isRead('u:msg-1')).toBe(true);
  });

  it('빈 배열 markRead는 무시', () => {
    const { result } = renderHook(() => useReadMentions());
    act(() => { result.current.markRead([]); });
    expect(window.localStorage.getItem('campfire:read-mentions')).toBeNull();
  });
});
