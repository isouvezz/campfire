import { useCallback, useEffect, useState } from 'react';

// 헤더 "내 활동" 버튼의 미읽음 합산 뱃지.
// = 현재 클래스의 멘션 미읽음(/unread, classId===현재) + DM 미읽음(/unread, classId===null)
//   + 안읽은 스레드 수(/activity/threads). 크로스클래스 멘션은 제외.
export function useActivityUnreadBadge({ classId, enabled }: { classId: string; enabled: boolean }) {
  const [count, setCount] = useState(0);
  const load = useCallback(async () => {
    try {
      const [unread, threads] = await Promise.all([
        fetch('/api/v1/unread').then((r) => r.json()),
        fetch(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`).then((r) => r.json()),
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
    return () => window.removeEventListener('thread-replied', refresh);
  }, [enabled, load]);
  return count;
}
