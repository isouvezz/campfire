import { useCallback, useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { isMentionForUser, type MentionSignal } from './_lib';

// 헤더 "내 활동" 버튼의 미읽음 합산 뱃지.
// = 현재 클래스의 멘션 미읽음(/unread, classId===현재) + DM 미읽음(/unread, classId===null)
//   + 안읽은 스레드 수(/activity/threads). 크로스클래스 멘션은 제외.
export function useActivityUnreadBadge({
  classId,
  enabled,
  socket,
  currentUserId,
}: {
  classId: string;
  enabled: boolean;
  socket?: Socket | null;
  currentUserId?: string;
}) {
  const [count, setCount] = useState(0);
  const load = useCallback(async () => {
    try {
      const [unread, threads] = await Promise.all([
        fetch('/api/v1/unread').then((r) => r.json()),
        // 클래스 컨텍스트가 없으면 스레드 미읽음은 0으로 디그레이드 — classId= 빈값 호출은 400.
        classId
          ? fetch(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`).then((r) => r.json())
          : Promise.resolve({ data: [] }),
      ]);
      const mentionDm = ((unread.data ?? []) as { classId: string | null; mentionCount: number }[])
        .filter((u) => u.classId === classId || u.classId === null)
        .reduce((s, u) => s + (u.mentionCount ?? 0), 0);
      const threadUnread = ((threads.data ?? []) as { unread: boolean }[]).filter((t) => t.unread).length;
      setCount(mentionDm + threadUnread);
    } catch {
      /* keep last count */
    }
  }, [classId]);
  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => load();
    window.addEventListener('thread-replied', refresh);
    window.addEventListener('campfire:read-mentions-changed', refresh);
    return () => {
      window.removeEventListener('thread-replied', refresh);
      window.removeEventListener('campfire:read-mentions-changed', refresh);
    };
  }, [enabled, load]);

  useEffect(() => {
    if (!enabled || !socket) return;
    const onMsg = (payload: MentionSignal & { channelId: string }) => {
      if (isMentionForUser(payload, currentUserId ?? null)) load();
    };
    socket.on('chat:message:received', onMsg);
    return () => { socket.off('chat:message:received', onMsg); };
  }, [enabled, socket, currentUserId, load]);

  return count;
}
