'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { ThreadReplyNotification } from './useThreadReplyNotifications';
import { useReadMentions, mentionKey } from './useReadMentions';
import { isMentionForUser, type MentionSignal } from './_lib';
import { isNotificationInScope } from '../lib/notification-scope';

// 헤더 알림(@) 점 판정용 최소 멘션 형태 — /api/v1/mentions 응답의 부분집합.
interface MinimalMention {
  kind: 'user' | 'group';
  id: string;
  notificationId?: string;
  isRead?: boolean;
  classId: string;
  channelType: string;
}

type IncomingMessage = MentionSignal & { channelId: string; id: string };

/**
 * 헤더 @ 아이콘 빨간 점 신호 = 알림함(NotificationInbox)의 hasUnread와 **동일 소스**.
 * = 미열람 멘션(/api/v1/mentions + useReadMentions 로컬 dismiss) OR 안 읽은 스레드 답글.
 *
 * 알림함과 같은 소스라 "모두 읽음"·항목 클릭 시 점도 함께 사라진다(useReadMentions 이벤트로
 * 인스턴스 간 동기화). DM은 멘션 피드에 없으므로 점에 섞이지 않는다.
 *
 * 즉시성: `chat:message:received` 소켓에서 나를 멘션한 메시지면 멘션 피드를 재요청 →
 * 멘션 도착 즉시 점이 켜진다(사이드바 안읽음과 동일한 권위 신호 isMentionForUser 사용).
 */
export function useMentionInboxUnread(
  threadNotifications: ThreadReplyNotification[],
  socket: Socket | null,
  currentUserId: string | null,
  // 현재 열린 클래스로 스코프 — 다른 클래스의 멘션·답글은 점에 섞이지 않는다.
  // 호출부에서 threadNotifications는 이미 현재 클래스로 필터해 전달한다(여기선 멘션만 필터).
  currentClassId: string | null,
): boolean {
  const [mentions, setMentions] = useState<MinimalMention[]>([]);
  const { isRead: isMentionDismissed } = useReadMentions();
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;

  const fetchMentions = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/mentions?limit=30');
      if (res.ok) {
        const json = (await res.json()) as { data: MinimalMention[] };
        setMentions(json.data);
      }
    } catch {
      /* 네트워크 오류 — 보수적으로 점 미표시 */
    }
  }, []);

  // 마운트(채널 진입) 시 1회 로드.
  useEffect(() => {
    void fetchMentions();
  }, [fetchMentions]);

  // 멘션 도착 즉시 재요청.
  useEffect(() => {
    if (!socket) return;
    const onMessage = (payload: IncomingMessage) => {
      if (isMentionForUser(payload, currentUserIdRef.current)) void fetchMentions();
    };
    socket.on('chat:message:received', onMessage);
    return () => { socket.off('chat:message:received', onMessage); };
  }, [socket, fetchMentions]);

  // 다른 인스턴스(알림함)에서 읽음 처리 시 서버 멘션 read 상태도 재동기화.
  useEffect(() => {
    const onRead = () => { void fetchMentions(); };
    window.addEventListener('campfire:read-mentions-changed', onRead);
    return () => window.removeEventListener('campfire:read-mentions-changed', onRead);
  }, [fetchMentions]);

  const hasUnreadMention = mentions.some(
    (m) =>
      isNotificationInScope(m, currentClassId) &&
      !isMentionDismissed(mentionKey(m)) &&
      (m.kind === 'group' ? m.isRead === false : true),
  );

  return threadNotifications.some((n) => !n.isRead) || hasUnreadMention;
}
