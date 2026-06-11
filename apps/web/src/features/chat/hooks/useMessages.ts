'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useIsomorphicLayoutEffect } from '@/lib/use-isomorphic-layout-effect';
import type { MessageDto } from '@campfire/shared';
import type { MessagePayload, MessageEditPayload, MessageDeletePayload } from '@campfire/shared';
import type { Socket } from 'socket.io-client';
import { playNotificationSound } from '@/lib/notification-sound';
import { isChannelMuted, isSoundEnabled } from '@/lib/notification-settings';
import { isSelfDnd } from '@/lib/self-status';
import { useToast } from '@/components/ui/Toast';
import { useBlockStore } from '../blockStore';
import {
  buildOptimisticMessage,
  checkSendRateLimit,
  isFailedMessageId,
  isOptimisticMessageId,
  makeFailedId,
  makeTempId,
  trimMessages,
} from './_lib';

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  fetchError: boolean;
  hasMore: boolean;
  loadMore: () => void;
  retryLoad: () => void;
  sendMessage: (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], options?: { bypassRateLimit?: boolean; mentionedUserIds?: string[]; replyToId?: string }) => Promise<void>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  retryMessage: (failedId: string) => void;
  dismissFailedMessage: (failedId: string) => void;
}

// 채널 재진입 시 stale-while-revalidate. 모듈 스코프라 hook mount/unmount를 넘어 살아남음.
// LRU(최근 사용 순) — 50+ 채널 방문 누적 시 100MB+ 메모리 risk 회귀. 최대 MAX_CHANNELS 채널만 보관.
const MESSAGE_CACHE_MAX_CHANNELS = 15;
type CachedChannel = { messages: MessageDto[]; hasMore: boolean; cursor: string | null };
// JS Map은 insertion order 유지 — set 시 delete + 재set으로 LRU 구현.
const messageCache = new Map<string, CachedChannel>();
function setCache(channelId: string, value: CachedChannel): void {
  if (messageCache.has(channelId)) messageCache.delete(channelId);
  messageCache.set(channelId, value);
  // 크기 초과 시 가장 오래된 entry 제거
  while (messageCache.size > MESSAGE_CACHE_MAX_CHANNELS) {
    const oldest = messageCache.keys().next().value;
    if (!oldest) break;
    messageCache.delete(oldest);
  }
}

export function useMessages(channelId: string | null, socket: Socket | null, currentUser?: { id: string; name: string; role?: string }, targetMessageId?: string | null, classId?: string | null, embedded?: boolean): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>(() => {
    if (!channelId) return [];
    return messageCache.get(channelId)?.messages ?? [];
  });
  const messagesRef = useRef<MessageDto[]>([]);
  messagesRef.current = messages;
  // channelId가 있으면 useEffect의 fetch 시작 전 한 프레임 동안 empty placeholder가 잠깐 보이던 회귀 방지.
  // 캐시 히트면 즉시 표시 가능하니 false로 시작 → skeleton flash 0.
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (!channelId) return false;
    return !messageCache.has(channelId);
  });
  const [hasMore, setHasMore] = useState<boolean>(() => {
    if (!channelId) return false;
    return messageCache.get(channelId)?.hasMore ?? false;
  });
  // 초기 로드 실패 시 true — 빈 채널처럼 보이는 문제 방지.
  // pagination(loadMore) 실패나 소켓 경로 실패는 추적하지 않음(재시도 흐름 없음).
  const [fetchError, setFetchError] = useState(false);
  const cursorRef = useRef<string | null>(
    channelId ? messageCache.get(channelId)?.cursor ?? null : null,
  );
  const lastLoadedChannelRef = useRef<string | null>(null);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  // 현재 보고 있는 클래스 id — sendMessage가 deps:[] (ref 패턴)라 최신값을 ref로 읽는다(ALEX course_id용).
  const classIdRef = useRef(classId);
  classIdRef.current = classId;
  // 임베드(내 활동 허브) 인스턴스 여부 — 메인 인스턴스만 thread-replied window 이벤트를 dispatch한다.
  // 둘 다 dispatch하면 useActivityFeed/Badge load가 2회 실행돼 중복 fetch. (메시지 상태 갱신은 둘 다 유지)
  const embeddedRef = useRef(embedded);
  embeddedRef.current = embedded;
  const { toast } = useToast();
  // sliding window timestamp ms array — 사용자 송신 시도 시각.
  // 1초·1분 양쪽 슬라이딩 창에서 cap 초과면 차단.
  const sendTimestampsRef = useRef<number[]>([]);

  // 채널 변경 시 stale-while-revalidate: 캐시 있으면 즉시 표시 + 백그라운드 refetch, 없으면 일반 fetch.
  useEffect(() => {
    if (channelId === lastLoadedChannelRef.current) return;
    lastLoadedChannelRef.current = channelId;

    if (!channelId) {
      cursorRef.current = null;
      setMessages([]);
      setHasMore(false);
      setIsLoading(false);
      setFetchError(false);
      return;
    }

    // 임베드 점프(channelId+targetMessageId 동시 마운트): 최신 로드를 건너뛰고 context effect가
    // 대상 메시지 창을 로드한다. 캐시 히트로 isLoading=false가 되어 토스트가 조기 발사되지 않도록
    // 로딩 상태를 강제 유지한다. (캐시된 최신 50건에 대상 옛 메시지가 없으면 MessageList의
    // target-scroll이 "메시지를 불러올 수 없습니다" 토스트를 잘못 띄우던 레이스 제거.)
    // 캐시 체크 + 최신 load()는 targetMessageId가 falsy일 때만 — 일반 내비게이션은 완전 동일.
    if (targetMessageId) {
      cursorRef.current = null;
      setMessages([]);
      setHasMore(false);
      setIsLoading(true);
      setFetchError(false);
      return;
    }

    setFetchError(false);
    const cached = messageCache.get(channelId);
    if (cached) {
      setMessages(cached.messages);
      setHasMore(cached.hasMore);
      cursorRef.current = cached.cursor;
      setIsLoading(false);
    } else {
      cursorRef.current = null;
      setMessages([]);
      setHasMore(false);
      setIsLoading(true);
    }

    const controller = new AbortController();

    async function load() {
      try {
        const res = await fetch(`/api/v1/channels/${channelId}/messages?limit=50`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!res.ok) { setFetchError(true); setIsLoading(false); return; }
        const json = await res.json() as {
          data: MessageDto[];
          meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
        };
        if (controller.signal.aborted) return;
        // 백그라운드 갱신 시 optimistic·failed 메시지 보존 (resyncMessages와 동일 머지 로직)
        setMessages((prev) => {
          const pending = prev.filter((m) => isOptimisticMessageId(m.id) || isFailedMessageId(m.id));
          const serverIds = new Set(json.data.map((m) => m.id));
          const keptPending = pending.filter((m) => !serverIds.has(m.id));
          return [...json.data, ...keptPending];
        });
        setFetchError(false);
        cursorRef.current = json.meta.pagination.nextCursor;
        setHasMore(json.meta.pagination.hasMore);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // network error — 초기 로드 실패 표시
        setFetchError(true);
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [channelId]);

  // 메시지 상태 변경 시 캐시 동기화. 다음 채널 재진입의 instant paint 재료.
  // isLoading guard: 초기 fetch 진행 중인 빈 배열을 캐시에 쓰는 것 방지.
  useEffect(() => {
    const ch = lastLoadedChannelRef.current;
    if (!ch || isLoading) return;
    setCache(ch, { messages, hasMore, cursor: cursorRef.current });
  }, [messages, hasMore, isLoading]);

  // targetMessageId가 설정되면 context API로 대상 메시지 중심 로드.
  // layout effect로 둬서 setIsLoading(true)가 MessageList(자식)의 passive 토스트 effect보다 먼저
  // 커밋되게 한다. (캐시된 채널로 점프 시 채널로더가 isLoading=false를 동기로 내려, passive였다면
  // MessageList가 "대상 없음"으로 오토스트하기 전에 로딩으로 가드가 안 됐다.)
  useIsomorphicLayoutEffect(() => {
    if (!targetMessageId || !channelId) return;

    const controller = new AbortController();

    async function loadContext() {
      setIsLoading(true);
      setFetchError(false);
      try {
        const res = await fetch(`/api/v1/channels/${channelId}/messages/${targetMessageId}/context?limit=25`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        // 권한 상실/삭제(403·404 등) → fetchError로 ChatPanel의 오류·재시도 UI로 폴백.
        // (일반 load() 경로와 동일한 처리 — 빈 채팅+정상 입력이 뜨던 회귀 제거)
        if (!res.ok) { setFetchError(true); setIsLoading(false); return; }
        const json = await res.json() as {
          data: MessageDto[];
          meta: { targetIndex: number; hasMoreBefore: boolean; hasMoreAfter: boolean };
        };
        if (controller.signal.aborted) return;
        setMessages(json.data.reverse());
        cursorRef.current = json.data.length > 0 ? json.data[json.data.length - 1]!.id : null;
        setHasMore(json.meta.hasMoreBefore);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    loadContext();
    return () => controller.abort();
  }, [targetMessageId, channelId]);

  // 소켓 재연결 시 현재 채널 메시지 리싱크 — 오프라인 구간에 수신된 메시지 보충
  const resyncMessages = useCallback(async () => {
    const chId = lastLoadedChannelRef.current;
    if (!chId) return;
    try {
      const res = await fetch(`/api/v1/channels/${chId}/messages?limit=50`);
      if (!res.ok) return;
      const json = await res.json() as { data: MessageDto[] };
      if (lastLoadedChannelRef.current !== chId) return; // await 중 채널 전환 가드
      setMessages((prev) => {
        // optimistic(temp)·failed 메시지는 보존, 서버 메시지는 id로 머지(중복 제거)
        const pending = prev.filter((m) => isOptimisticMessageId(m.id) || isFailedMessageId(m.id));
        const serverIds = new Set(json.data.map((m) => m.id));
        const keptPending = pending.filter((m) => !serverIds.has(m.id));
        return [...json.data, ...keptPending];
      });
    } catch { /* non-critical */ }
  }, []);

  // Socket.io 룸 join/leave + reconnect re-join
  useEffect(() => {
    if (!socket || !channelId) return;

    const joinRoom = () => {
      socket.emit('chat:channel:join', channelId);
      // useSocket의 joinedChannelsRef에도 등록 (reconnect 시 재가입용)
      window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [channelId] }));
    };
    joinRoom();

    // reconnect 시 자동 re-join + 메시지 리싱크 (오프라인 구간 수신 누락 방지)
    const handleReconnectJoin = () => {
      joinRoom();
      void resyncMessages();
    };
    socket.on('connect', handleReconnectJoin);

    return () => {
      socket.off('connect', handleReconnectJoin);
      // 주의: 여기서 'chat:channel:leave'를 emit하면 안 된다. `channel:${id}` 룸은
      // 백그라운드 안읽음 신호(chat:message:received → useUnreadCounts)의 단일 소스이고,
      // init이 모든 접근 가능 채널·DM을 이 룸에 일괄 가입(chat:channels:join-batch)시킨다.
      // 채널 전환 때 leave하면 그 가입을 무효화해, 보다가 떠난 채널(특히 DM)의 새 메시지가
      // 도착해도 사이드바 미확인/토스트가 안 뜬다(TASK-6316). dwell은 join 시
      // closeOtherTargetsOfSameType로 관리되어 leave와 무관하므로 제거해도 영향 없음.
    };
  }, [socket, channelId, resyncMessages]);

  // 강의 채팅 일괄 삭제 → 해당 채널 메시지·페이지네이션·모듈 캐시를 모두 초기화.
  // 캐시도 비워야 채널 재진입/리마운트 시 stale 메시지가 되살아나지 않고,
  // hasMore/cursor도 리셋해야 빈 목록에서 "이전 메시지" 잔존·stale 커서 재요청을 막는다.
  const clearChannelMessages = useCallback((clearedChannelId: string) => {
    messageCache.delete(clearedChannelId);
    if (lastLoadedChannelRef.current !== clearedChannelId) return;
    setMessages([]);
    setHasMore(false);
    cursorRef.current = null;
  }, []);

  // 삭제를 실행한 매니저 본인의 즉시 반영 — 소켓 broadcast 실패(redis 등)에도
  // 화면이 stale로 남지 않도록, DELETE 성공 시 dock이 dispatch하는 로컬 이벤트도 처리한다.
  useEffect(() => {
    function onLocalCleared(e: Event) {
      const cleared = (e as CustomEvent<{ channelId: string }>).detail?.channelId;
      if (cleared) clearChannelMessages(cleared);
    }
    window.addEventListener('campfire:channel-messages-cleared', onLocalCleared);
    return () => window.removeEventListener('campfire:channel-messages-cleared', onLocalCleared);
  }, [clearChannelMessages]);

  // Socket.io 실시간 메시지 수신 (다른 사용자의 메시지)
  useEffect(() => {
    if (!socket) return;

    function handleReceived(payload: MessagePayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;

      // 차단한 사용자가 보낸 메시지는 라이브로 추가하지 않는다. REST 조회는 서버가 이미 제외하므로
      // 소켓 실시간 경로만 클라에서 막으면 일관됨.
      if (useBlockStore.getState().blockedUserIds.includes(payload.userId)) return;

      // 본인이 보낸 메시지 broadcast는 무시 — REST/socket-ack로 직접 확정 처리하므로
      // broadcast로 또 받으면 optimistic(tempId)와 dedupe 안 되어 중복 표시됨.
      // (텍스트 socket 경로는 server가 socket.to()로 본인 제외 broadcast — 이 분기는 첨부 REST 경로용)
      if (currentUserRef.current?.id && payload.userId === currentUserRef.current.id && !payload.poll) return;

      const msg: MessageDto = {
        id: payload.id,
        channelId: payload.channelId,
        userId: payload.userId,
        userName: payload.userName,
        userAvatarUrl: payload.userAvatarUrl ?? null,
        userRole: payload.userRole ?? undefined,
        content: payload.content,
        createdAt: payload.createdAt,
        updatedAt: payload.createdAt,
        attachments: payload.attachments,
        replyTo: payload.replyTo ?? null,
        poll: payload.poll,
      };

      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return trimMessages([msg, ...prev]);
      });

      // 탭이 비활성 + 음소거 아닌 채널 + 소리 활성화 + DND 아닐 때 알림음
      if (document.hidden && isSoundEnabled() && !isChannelMuted(payload.channelId) && !isSelfDnd()) {
        playNotificationSound();
      }
    }

    function handleEdited(payload: MessageEditPayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.id ? { ...m, content: payload.content, updatedAt: payload.updatedAt } : m,
        ),
      );
    }

    function handleDeleted(payload: MessageDeletePayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.id));
    }

    // 강의 채팅 일괄 삭제(매니저) → 해당 채널 메시지 전부 비우기.
    function handleChannelMessagesCleared(payload: { channelId: string }) {
      clearChannelMessages(payload.channelId);
    }

    function handleReactionUpdated(payload: { messageId: string }) {
      window.dispatchEvent(new CustomEvent('reaction-updated', { detail: payload }));
    }

    function handlePollUpdated(payload: { messageId: string; poll: import('@campfire/shared').PollDto }) {
      setMessages((prev) => prev.map((m) => (m.id === payload.messageId ? { ...m, poll: payload.poll } : m)));
    }

    // 핀 변경 → PinPanel에 전파 + 현재 채널이면 타임라인 메시지의 pinnedAt 동기화.
    // 소켓 이벤트는 messageId/새 상태를 싣지 않으므로 pins를 재조회해 전체 메시지에 반영.
    // (없으면 토글 직후 배지·핀 활성색이 리로드 전까지 stale)
    async function handlePinChanged(payload: { channelId: string }) {
      window.dispatchEvent(new CustomEvent('pin-changed', { detail: payload }));
      if (lastLoadedChannelRef.current !== payload.channelId) return;
      try {
        const res = await fetch(`/api/v1/channels/${payload.channelId}/pins`);
        if (!res.ok) return;
        const json = await res.json() as { data: { id: string; pinnedAt: string }[] };
        // await 동안 채널 전환됐으면 다른 채널 메시지에 잘못 반영 방지
        if (lastLoadedChannelRef.current !== payload.channelId) return;
        const pinnedMap = new Map(json.data.map((p) => [p.id, p.pinnedAt]));
        setMessages((prev) => prev.map((m) => {
          const next = pinnedMap.get(m.id) ?? null;
          return m.pinnedAt === next ? m : { ...m, pinnedAt: next };
        }));
      } catch { /* non-critical: 다음 로드 시 보정 */ }
    }

    // 스레드 답글 → replyCount 갱신 + ThreadPanel에 전파
    function handleThreadReplied(payload: { parentMessageId: string }) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.parentMessageId
            ? { ...m, replyCount: (m.replyCount ?? 0) + 1 }
            : m,
        ),
      );
      // 임베드 인스턴스는 이벤트 dispatch를 건너뛴다 — 메인 인스턴스가 이미 한 번 발사하므로
      // 중복 발사를 막는다. (메시지 replyCount 갱신은 위에서 임베드도 그대로 수행)
      if (!embeddedRef.current) {
        window.dispatchEvent(new CustomEvent('thread-replied', { detail: payload }));
      }
    }

    // 채널 생성/삭제 → AppShell에 전파
    function handleChannelCreated(data: unknown) {
      window.dispatchEvent(new CustomEvent('channel-created', { detail: data }));
      // 새 채널 소켓 룸도 join
      const channelData = (data as { channel?: { id?: string } })?.channel;
      if (channelData?.id) {
        window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [channelData.id] }));
      }
    }
    function handleChannelDeleted(data: unknown) {
      window.dispatchEvent(new CustomEvent('channel-deleted', { detail: data }));
    }

    // DM 생성 → 사이드바 DM 목록 갱신 + 소켓 룸 join
    function handleDmCreated(data: { channelId: string }) {
      window.dispatchEvent(new Event('dm-list-refresh'));
      // 새 DM 채널 소켓 룸 join
      window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [data.channelId] }));
    }

    socket.on('chat:message:received', handleReceived);
    socket.on('chat:message:edited', handleEdited);
    socket.on('chat:message:deleted', handleDeleted);
    socket.on('chat:channel:messages:cleared', handleChannelMessagesCleared);
    socket.on('chat:reaction:updated', handleReactionUpdated);
    socket.on('chat:poll:updated', handlePollUpdated);
    socket.on('chat:pin:changed', handlePinChanged);
    socket.on('chat:thread:replied', handleThreadReplied);
    socket.on('channel:created', handleChannelCreated);
    socket.on('channel:deleted', handleChannelDeleted);
    socket.on('dm:created', handleDmCreated);
    return () => {
      socket.off('chat:message:received', handleReceived);
      socket.off('chat:message:edited', handleEdited);
      socket.off('chat:message:deleted', handleDeleted);
      socket.off('chat:channel:messages:cleared', handleChannelMessagesCleared);
      socket.off('chat:reaction:updated', handleReactionUpdated);
      socket.off('chat:poll:updated', handlePollUpdated);
      socket.off('chat:pin:changed', handlePinChanged);
      socket.off('chat:thread:replied', handleThreadReplied);
      socket.off('channel:created', handleChannelCreated);
      socket.off('channel:deleted', handleChannelDeleted);
      socket.off('dm:created', handleDmCreated);
    };
  }, [socket, clearChannelMessages]);

  // Thread reply → 소켓으로 다른 사용자에게 알림
  useEffect(() => {
    function handleThreadRequest(e: Event) {
      const { channelId: chId, parentMessageId } = (e as CustomEvent).detail as { channelId: string; parentMessageId: string };
      const s = socketRef.current;
      if (s?.connected) {
        s.emit('chat:thread:replied', { channelId: chId, parentMessageId });
      }
    }
    window.addEventListener('thread-reply-request', handleThreadRequest);
    return () => window.removeEventListener('thread-reply-request', handleThreadRequest);
  }, []);

  // 비공개 채널 멤버 추가 → 소켓으로 초대 알림
  useEffect(() => {
    function handleMemberAdded(e: Event) {
      const detail = (e as CustomEvent).detail as { classId: string; channelId: string; userId: string; channelName: string };
      const s = socketRef.current;
      if (s?.connected) {
        s.emit('channel:member:added', {
          classId: detail.classId,
          channelId: detail.channelId,
          userId: detail.userId,
          channel: { id: detail.channelId, classId: detail.classId, name: detail.channelName, type: 'TEXT', isPrivate: true, createdAt: new Date().toISOString() },
        });
      }
    }
    window.addEventListener('channel-member-added', handleMemberAdded);
    return () => window.removeEventListener('channel-member-added', handleMemberAdded);
  }, []);

  // Pin toggle → 소켓으로 알림
  useEffect(() => {
    function handlePinToggle(e: Event) {
      const { channelId: chId } = (e as CustomEvent).detail as { channelId: string };
      const s = socketRef.current;
      if (s?.connected) {
        s.emit('chat:pin:changed', chId);
      }
    }
    window.addEventListener('pin-toggle-request', handlePinToggle);
    return () => window.removeEventListener('pin-toggle-request', handlePinToggle);
  }, []);

  // ReactionBar → 소켓으로 reaction toggle emit
  useEffect(() => {
    function handleToggleRequest(e: Event) {
      const { messageId, emoji } = (e as CustomEvent).detail as { messageId: string; emoji: string };
      const s = socketRef.current;
      if (s?.connected) {
        s.emit('chat:reaction:toggle', { messageId, emoji });
      } else {
        // 소켓 미연결 시 REST 폴백
        fetch(`/api/v1/messages/${messageId}/reactions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emoji }),
        }).catch(() => {});
      }
    }
    window.addEventListener('reaction-toggle-request', handleToggleRequest);
    return () => window.removeEventListener('reaction-toggle-request', handleToggleRequest);
  }, []);

  // 스레드 답글 추가 시 부모 메시지의 replyCount 갱신 (로컬 이벤트)
  useEffect(() => {
    function handleThreadReply(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === detail.parentMessageId
            ? { ...m, replyCount: (m.replyCount ?? 0) + 1 }
            : m,
        ),
      );
    }
    window.addEventListener('thread-reply-added', handleThreadReply);
    return () => window.removeEventListener('thread-reply-added', handleThreadReply);
  }, []);

  const loadMore = useCallback(() => {
    if (isLoading || !hasMore || !cursorRef.current || !lastLoadedChannelRef.current) return;

    const ch = lastLoadedChannelRef.current;
    const cursor = cursorRef.current;

    setIsLoading(true);
    fetch(`/api/v1/channels/${ch}/messages?limit=50&cursor=${cursor}`)
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (!json) { setIsLoading(false); return; }
        const data = json as {
          data: MessageDto[];
          meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
        };
        setMessages((prev) => trimMessages([...prev, ...data.data]));
        cursorRef.current = data.meta.pagination.nextCursor;
        setHasMore(data.meta.pagination.hasMore);
        setIsLoading(false);
      })
      .catch(() => setIsLoading(false));
  }, [isLoading, hasMore]);

  const sendMessage = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], options?: { bypassRateLimit?: boolean; mentionedUserIds?: string[]; replyToId?: string }) => {
    const ch = lastLoadedChannelRef.current;
    if (!ch) return;

    // 송신 rate limit (재전송/reconnect 큐는 우회).
    if (!options?.bypassRateLimit) {
      const result = checkSendRateLimit(sendTimestampsRef.current, Date.now());
      if (!result.allowed) {
        toast(result.message, 'error');
        return;
      }
      sendTimestampsRef.current = result.timestamps;
    }

    const nowMs = Date.now();
    const tempId = makeTempId(nowMs);
    // PR #70로 mount 시점부터 session이 정상이라 currentUserRef.current는 항상 채워져 있음.
    // 만약 race로 빈 값이면 fallback에 의존 (server ack가 정확한 정보로 갱신).
    const optimistic = buildOptimisticMessage({
      tempId,
      channelId: ch,
      content,
      attachments,
      sender: currentUserRef.current,
      isoNow: new Date(nowMs).toISOString(),
    });

    setMessages((prev) => [optimistic, ...prev]);

    const s = socketRef.current;
    // 첨부파일이 있으면 REST로 보냄 (소켓은 텍스트만)
    if (s?.connected && !attachments?.length) {
      s.emit(
        'chat:message:send',
        { channelId: ch, content, ...(options?.mentionedUserIds?.length ? { mentionedUserIds: options.mentionedUserIds } : {}), ...(options?.replyToId ? { replyToId: options.replyToId } : {}), ...(classIdRef.current ? { contextClassId: classIdRef.current } : {}) },
        (result: { ok: boolean; messageId?: string; userId?: string; userName?: string; userAvatarUrl?: string | null; userRole?: string | null; replyTo?: MessageDto['replyTo']; error?: string }) => {
          if (result.ok && result.messageId) {
            // ack 성공: 낙관적 메시지를 확정된 메시지로 교체
            // 서버 ack에 userName/userId/userAvatarUrl/userRole 포함되므로 그것을 우선 사용
            // (clientside currentUserRef가 race로 비어있어도 항상 정확한 발신자 표시)
            const confirmedId = result.messageId;
            const user = currentUserRef.current;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempId
                  ? {
                      ...m,
                      id: confirmedId,
                      userId: result.userId ?? user?.id ?? m.userId,
                      userName: result.userName ?? user?.name ?? m.userName,
                      userAvatarUrl: result.userAvatarUrl ?? m.userAvatarUrl,
                      userRole: result.userRole ?? m.userRole,
                      replyTo: result.replyTo ?? m.replyTo ?? null,
                    }
                  : m,
              ),
            );
          } else {
            // 실패: 메시지를 failed 상태로 표시 (재시도 가능)
            setMessages((prev) =>
              prev.map((m) => (m.id === tempId ? { ...m, id: makeFailedId(tempId) } : m)),
            );
          }
        },
      );
      return;
    }

    // REST 폴백
    const res = await fetch(`/api/v1/channels/${ch}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content,
        ...(attachments ? { attachments } : {}),
        ...(options?.mentionedUserIds?.length ? { mentionedUserIds: options.mentionedUserIds } : {}),
        ...(options?.replyToId ? { replyToId: options.replyToId } : {}),
      }),
    });

    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setMessages((prev) => prev.map((m) => (m.id === tempId ? json.data : m)));
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, id: makeFailedId(tempId) } : m)),
      );
    }
  }, []);

  const editMessage = useCallback((messageId: string, content: string) => {
    // 원본 보존 (실패 시 롤백용)
    let originalContent = content;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id === messageId) {
          originalContent = m.content;
          return { ...m, content, updatedAt: new Date().toISOString() };
        }
        return m;
      }),
    );

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:edit', { messageId, content }, (result: { ok: boolean }) => {
        if (!result.ok) {
          // 실패 시 원본 복원 — 전체 재조회 대신 해당 메시지만 되돌림
          setMessages((prev) =>
            prev.map((m) => m.id === messageId ? { ...m, content: originalContent } : m),
          );
          toast('메시지를 수정할 수 없습니다', 'error');
        }
      });
    } else {
      // 오프라인: REST 폴백
      fetch(`/api/v1/messages/${messageId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      }).then((res) => {
        if (!res.ok) {
          setMessages((prev) =>
            prev.map((m) => m.id === messageId ? { ...m, content: originalContent } : m),
          );
          toast('메시지를 수정할 수 없습니다', 'error');
        }
      }).catch(() => {
        setMessages((prev) =>
          prev.map((m) => m.id === messageId ? { ...m, content: originalContent } : m),
        );
        toast('메시지를 수정할 수 없습니다', 'error');
      });
    }
  }, [toast]);

  const deleteMessage = useCallback((messageId: string) => {
    // 삭제 전 메시지 백업 (실패 시 복원용)
    let deleted: MessageDto | undefined;
    setMessages((prev) => {
      deleted = prev.find((m) => m.id === messageId);
      return prev.filter((m) => m.id !== messageId);
    });

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:delete', { messageId }, (result: { ok: boolean }) => {
        if (result.ok) {
          toast('메시지가 삭제되었습니다', 'success');
        } else {
          // 실패 시 메시지 복원 + 에러 토스트
          if (deleted) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === messageId)) return prev;
              return [deleted!, ...prev].sort((a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
              );
            });
          }
          toast('메시지를 삭제할 수 없습니다', 'error');
        }
      });
    } else {
      // 오프라인: REST 폴백
      fetch(`/api/v1/messages/${messageId}`, { method: 'DELETE' })
        .then((res) => {
          if (res.ok) {
            toast('메시지가 삭제되었습니다', 'success');
          } else {
            if (deleted) {
              setMessages((prev) => {
                if (prev.some((m) => m.id === messageId)) return prev;
                return [deleted!, ...prev].sort((a, b) =>
                  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
                );
              });
            }
            toast('메시지를 삭제할 수 없습니다', 'error');
          }
        })
        .catch(() => {
          if (deleted) {
            setMessages((prev) => {
              if (prev.some((m) => m.id === messageId)) return prev;
              return [deleted!, ...prev].sort((a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
              );
            });
          }
          toast('연결이 끊겨 처리할 수 없습니다', 'error');
        });
    }
  }, [toast]);

  // 실패한 메시지 재전송 — 사용자가 직접 retry 버튼 클릭. rate limit 우회 (이미 1회 차단된 송신).
  const retryMessage = useCallback((failedId: string) => {
    const msg = messagesRef.current.find((m) => m.id === failedId);
    if (!msg) return;
    // 실패 메시지 제거 후 재전송
    setMessages((prev) => prev.filter((m) => m.id !== failedId));
    sendMessage(msg.content, msg.attachments, { bypassRateLimit: true });
  }, [sendMessage]);

  // 실패한 메시지 삭제
  const dismissFailedMessage = useCallback((failedId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== failedId));
  }, []);

  // 초기 fetch 실패 시 사용자가 수동 재시도 — fetchError를 지우고 채널 로드를 재트리거.
  // 채널 전환 경쟁 가드: 재시도 중 채널이 바뀌면 결과를 무시(stale 데이터 오염 방지).
  const retryLoad = useCallback(() => {
    const ch = lastLoadedChannelRef.current;
    if (!ch) return;
    setFetchError(false);
    setIsLoading(true);
    const controller = new AbortController();
    fetch(`/api/v1/channels/${ch}/messages?limit=50`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        if (lastLoadedChannelRef.current !== ch) return;
        if (!res.ok) { setFetchError(true); setIsLoading(false); return; }
        return res.json() as Promise<{ data: MessageDto[]; meta: { pagination: { nextCursor: string | null; hasMore: boolean } } }>;
      })
      .then((json) => {
        if (!json || controller.signal.aborted) return;
        if (lastLoadedChannelRef.current !== ch) return;
        setMessages((prev) => {
          const pending = prev.filter((m) => isOptimisticMessageId(m.id) || isFailedMessageId(m.id));
          const serverIds = new Set(json.data.map((m) => m.id));
          const keptPending = pending.filter((m) => !serverIds.has(m.id));
          return [...json.data, ...keptPending];
        });
        setFetchError(false);
        cursorRef.current = json.meta.pagination.nextCursor;
        setHasMore(json.meta.pagination.hasMore);
        setIsLoading(false);
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        setFetchError(true);
        setIsLoading(false);
      });
  }, []);

  // 소켓 재연결 시 실패한 메시지 자동 재전송 (오프라인 큐)
  // socket을 dep에 포함해 소켓 인스턴스 교체 시 새 인스턴스에도 리스너 등록.
  useEffect(() => {
    const s = socketRef.current;
    if (!s) return;

    function handleReconnect() {
      const failed = messagesRef.current.filter((m) => isFailedMessageId(m.id));
      if (failed.length === 0) return;
      // 오래된 순으로 재전송 (배열은 최신순이라 reverse). rate limit 우회 — 큐 burst가 트리거하지 않게.
      [...failed].reverse().forEach((m) => {
        setMessages((prev) => prev.filter((x) => x.id !== m.id));
        sendMessage(m.content, m.attachments, { bypassRateLimit: true });
      });
    }

    s.on('connect', handleReconnect);
    return () => { s.off('connect', handleReconnect); };
  }, [socket, sendMessage]);

  return { messages, isLoading, fetchError, hasMore, loadMore, retryLoad, sendMessage, editMessage, deleteMessage, retryMessage, dismissFailedMessage };
}
