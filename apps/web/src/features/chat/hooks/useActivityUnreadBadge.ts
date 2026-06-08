import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { isMentionForUser, type MentionSignal } from './_lib';

// 헤더 "내 활동" 버튼의 미읽음 합산 뱃지.
// = 현재 클래스의 멘션 미읽음(/mentions, classId===현재 && isRead===false)
//   + 안읽은 스레드 수(/activity/threads)
//   + DM 미읽음(/unread, classId===null).
//
// 멘션 부분이 /unread(lastReadAt 기반)가 아니라 /mentions(notification.isRead 기반)인 이유:
// 허브에서 멘션을 읽으면 notification.isRead만 PATCH되고 lastReadAt은 안 바뀌므로 /unread는
// 그대로였다(뱃지가 안 떨어지는 M1 발산). 목록과 동일한 권위 소스(/mentions, isRead)로 통일해
// 뱃지==목록을 정확히 맞추고 멘션/스레드 더블카운트(서로 다른 notification 타입이라 비중복)도 제거.
// DM은 notification 기반이 아니라 lastReadAt 기반이 정당하므로 /unread(classId===null)를 유지.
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
      const [mentions, threads, unread] = await Promise.all([
        // classId를 서버로 보내 멘션 카운트를 현재 클래스 내부로 스코프(목록과 동일 권위, M4).
        classId
          ? fetch(`/api/v1/mentions?limit=50&classId=${encodeURIComponent(classId)}`).then((r) => r.json())
          : Promise.resolve({ data: [] }),
        // 클래스 컨텍스트가 없으면 스레드 미읽음은 0으로 디그레이드 — classId= 빈값 호출은 400.
        classId
          ? fetch(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`).then((r) => r.json())
          : Promise.resolve({ data: [] }),
        fetch('/api/v1/unread').then((r) => r.json()),
      ]);
      // 멘션: 현재 클래스 && 안읽음(isRead===false). 크로스클래스 제외.
      const mentionUnread = ((mentions.data ?? []) as { classId: string; isRead?: boolean }[])
        .filter((m) => m.classId === classId && !(m.isRead ?? false)).length;
      const threadUnread = ((threads.data ?? []) as { unread: boolean }[]).filter((t) => t.unread).length;
      // DM: classId===null인 채널의 미읽음 메시지 수(lastReadAt 기반).
      const dmUnread = ((unread.data ?? []) as { classId: string | null; mentionCount: number }[])
        .filter((u) => u.classId === null)
        .reduce((s, u) => s + (u.mentionCount ?? 0), 0);
      setCount(mentionUnread + threadUnread + dmUnread);
    } catch {
      /* keep last count */
    }
  }, [classId]);
  // 소켓/윈도우 이벤트 구동 재조회를 300ms trailing-debounce로 합친다 — 뱃지는 허브가 닫혀도 항상
  // enabled라서 @all 공지·연속 DM 버스트에서 메시지마다 load()(3 fetch)가 쌓이는 fetch 증폭을 막는다.
  // 초기 mount load()는 즉시(아래 enabled 이펙트).
  const scheduleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleLoad = useCallback(() => {
    if (scheduleRef.current) clearTimeout(scheduleRef.current);
    scheduleRef.current = setTimeout(() => { load(); }, 300);
  }, [load]);
  // 언마운트 시 대기 중인 타이머 정리 — setState-after-unmount·타이머 누수 방지.
  useEffect(() => () => { if (scheduleRef.current) clearTimeout(scheduleRef.current); }, []);

  useEffect(() => {
    if (enabled) load();
  }, [enabled, load]);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => scheduleLoad();
    window.addEventListener('thread-replied', refresh);
    window.addEventListener('campfire:read-mentions-changed', refresh);
    return () => {
      window.removeEventListener('thread-replied', refresh);
      window.removeEventListener('campfire:read-mentions-changed', refresh);
    };
  }, [enabled, scheduleLoad]);

  useEffect(() => {
    if (!enabled || !socket) return;
    const onMsg = (payload: MentionSignal & { channelId: string }) => {
      if (isMentionForUser(payload, currentUserId ?? null)) scheduleLoad();
    };
    socket.on('chat:message:received', onMsg);
    return () => { socket.off('chat:message:received', onMsg); };
  }, [enabled, socket, currentUserId, scheduleLoad]);

  // reconnect 시 재동기화 — 끊긴 동안 놓친 멘션/DM/스레드답글 신호 복원.
  useEffect(() => {
    if (!enabled || !socket) return;
    const onConnect = () => scheduleLoad();
    socket.on('connect', onConnect);
    return () => { socket.off('connect', onConnect); };
  }, [enabled, socket, scheduleLoad]);

  return count;
}
