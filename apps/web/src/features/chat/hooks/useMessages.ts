'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto } from '@campfire/shared';
import type { MessagePayload, MessageEditPayload, MessageDeletePayload } from '@campfire/shared';
import type { Socket } from 'socket.io-client';
import { playNotificationSound } from '@/lib/notification-sound';
import { isChannelMuted, isSoundEnabled } from '@/lib/notification-settings';
import { useToast } from '@/components/ui/Toast';

// 클라 측 송신 rate limit — 정상 사용자 실수 폭주 방지 (악의적 abuse 차단은 서버 측 별도 layer 필요).
// 정책: 1초 3건 또는 분당 30건. 일반 채널 빈도(분당 5-10건)의 3-6배 마진.
const RATE_LIMIT_PER_SECOND = 3;
const RATE_LIMIT_PER_MINUTE = 30;

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  sendMessage: (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], options?: { bypassRateLimit?: boolean }) => Promise<void>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
  retryMessage: (failedId: string) => void;
  dismissFailedMessage: (failedId: string) => void;
}

// 메모리 내 최대 메시지 수 (이 이상이면 오래된 메시지부터 제거)
const MAX_MESSAGES = 500;

function trimMessages(msgs: MessageDto[]): MessageDto[] {
  return msgs.length > MAX_MESSAGES ? msgs.slice(0, MAX_MESSAGES) : msgs;
}

export function useMessages(channelId: string | null, socket: Socket | null, currentUser?: { id: string; name: string; role?: string }, targetMessageId?: string | null): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const messagesRef = useRef<MessageDto[]>([]);
  messagesRef.current = messages;
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const lastLoadedChannelRef = useRef<string | null>(null);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const { toast } = useToast();
  // sliding window timestamp ms array — 사용자 송신 시도 시각.
  // 1초·1분 양쪽 슬라이딩 창에서 cap 초과면 차단.
  const sendTimestampsRef = useRef<number[]>([]);

  // 채널 변경 시에만 히스토리 로드
  useEffect(() => {
    if (channelId === lastLoadedChannelRef.current) return;
    lastLoadedChannelRef.current = channelId;

    cursorRef.current = null;
    setMessages([]);
    setHasMore(false);

    if (!channelId) return;

    const controller = new AbortController();

    async function load() {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/v1/channels/${channelId}/messages?limit=50`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (!res.ok) { setIsLoading(false); return; }
        const json = await res.json() as {
          data: MessageDto[];
          meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
        };
        if (controller.signal.aborted) return;
        setMessages(json.data);
        cursorRef.current = json.meta.pagination.nextCursor;
        setHasMore(json.meta.pagination.hasMore);
      } catch (e) {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // network error — non-critical
      } finally {
        if (!controller.signal.aborted) setIsLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [channelId]);

  // targetMessageId가 설정되면 context API로 대상 메시지 중심 로드
  useEffect(() => {
    if (!targetMessageId || !channelId) return;

    const controller = new AbortController();

    async function loadContext() {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/v1/channels/${channelId}/messages/${targetMessageId}/context?limit=25`, { signal: controller.signal });
        if (controller.signal.aborted || !res.ok) { if (!controller.signal.aborted) setIsLoading(false); return; }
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

  // Socket.io 룸 join/leave + reconnect re-join
  useEffect(() => {
    if (!socket || !channelId) return;

    const joinRoom = () => {
      socket.emit('chat:channel:join', channelId);
      // useSocket의 joinedChannelsRef에도 등록 (reconnect 시 재가입용)
      window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [channelId] }));
    };
    joinRoom();

    // reconnect 시 자동 re-join
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
      socket.emit('chat:channel:leave', channelId);
    };
  }, [socket, channelId]);

  // Socket.io 실시간 메시지 수신 (다른 사용자의 메시지)
  useEffect(() => {
    if (!socket) return;

    function handleReceived(payload: MessagePayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;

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
      };

      setMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return trimMessages([msg, ...prev]);
      });

      // 탭이 비활성 + 음소거 아닌 채널 + 소리 활성화 시 알림음
      if (document.hidden && isSoundEnabled() && !isChannelMuted(payload.channelId)) {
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

    function handleReactionUpdated(payload: { messageId: string }) {
      window.dispatchEvent(new CustomEvent('reaction-updated', { detail: payload }));
    }

    // 핀 변경 → PinPanel에 전파
    function handlePinChanged(payload: { channelId: string }) {
      window.dispatchEvent(new CustomEvent('pin-changed', { detail: payload }));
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
      window.dispatchEvent(new CustomEvent('thread-replied', { detail: payload }));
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
    socket.on('chat:reaction:updated', handleReactionUpdated);
    socket.on('chat:pin:changed', handlePinChanged);
    socket.on('chat:thread:replied', handleThreadReplied);
    socket.on('channel:created', handleChannelCreated);
    socket.on('channel:deleted', handleChannelDeleted);
    socket.on('dm:created', handleDmCreated);
    return () => {
      socket.off('chat:message:received', handleReceived);
      socket.off('chat:message:edited', handleEdited);
      socket.off('chat:message:deleted', handleDeleted);
      socket.off('chat:reaction:updated', handleReactionUpdated);
      socket.off('chat:pin:changed', handlePinChanged);
      socket.off('chat:thread:replied', handleThreadReplied);
      socket.off('channel:created', handleChannelCreated);
      socket.off('channel:deleted', handleChannelDeleted);
      socket.off('dm:created', handleDmCreated);
    };
  }, [socket]);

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

  const sendMessage = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], options?: { bypassRateLimit?: boolean }) => {
    const ch = lastLoadedChannelRef.current;
    if (!ch) return;

    // 송신 rate limit (재전송/reconnect 큐는 우회).
    if (!options?.bypassRateLimit) {
      const now = Date.now();
      // 1분 이전 timestamp pruning
      sendTimestampsRef.current = sendTimestampsRef.current.filter((t) => now - t < 60_000);
      const lastSec = sendTimestampsRef.current.filter((t) => now - t < 1_000).length;
      const lastMin = sendTimestampsRef.current.length;
      if (lastSec >= RATE_LIMIT_PER_SECOND || lastMin >= RATE_LIMIT_PER_MINUTE) {
        toast('메시지를 너무 빨리 보내고 있습니다 (1초 3건 / 분당 30건 한도)', 'error');
        return;
      }
      sendTimestampsRef.current.push(now);
    }

    const tempId = `temp-${Date.now()}`;
    // 첨부파일도 optimistic 단계에 포함 — 안 그러면 서버 ack 후 메시지 높이가 자라면서
    // 새 메시지 추가 useEffect의 scrollIntoView가 이미 지나간 시점이 되어 첨부 영역이 viewport 아래로 묻힘
    const optimisticAttachments = attachments?.map((a, i) => ({
      id: `${tempId}-att-${i}`,
      fileName: a.fileName,
      fileSize: a.fileSize,
      mimeType: a.mimeType,
      url: a.url,
    }));

    // PR #70로 mount 시점부터 session이 정상이라 currentUserRef.current는 항상 채워져 있음.
    // 만약 race로 빈 값이면 fallback에 의존 (server ack가 정확한 정보로 갱신).
    const sender = currentUserRef.current;
    // createdAt/updatedAt은 반드시 동일 ISO string으로 채운다.
    // 별개로 new Date().toISOString()을 두 번 호출하면 ms 경계를 가로지를 때 1ms 차이가 나고,
    // ack 후에도 그 값이 남아 isEdited=true로 평가되어 "(수정됨)"이 잘못 표시되는 race가 있다.
    const now = new Date().toISOString();
    const optimistic: MessageDto = {
      id: tempId,
      channelId: ch,
      userId: sender?.id ?? '',
      userName: sender?.name ?? '',
      userRole: sender?.role,
      content,
      attachments: optimisticAttachments,
      createdAt: now,
      updatedAt: now,
    };

    setMessages((prev) => [optimistic, ...prev]);

    const s = socketRef.current;
    // 첨부파일이 있으면 REST로 보냄 (소켓은 텍스트만)
    if (s?.connected && !attachments?.length) {
      s.emit(
        'chat:message:send',
        { channelId: ch, content },
        (result: { ok: boolean; messageId?: string; userId?: string; userName?: string; userAvatarUrl?: string | null; userRole?: string | null; error?: string }) => {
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
                    }
                  : m,
              ),
            );
          } else {
            // 실패: 메시지를 failed 상태로 표시 (재시도 가능)
            setMessages((prev) =>
              prev.map((m) => (m.id === tempId ? { ...m, id: `failed-${tempId}` } : m)),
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
      body: JSON.stringify({ content, ...(attachments ? { attachments } : {}) }),
    });

    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setMessages((prev) => prev.map((m) => (m.id === tempId ? json.data : m)));
    } else {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, id: `failed-${tempId}` } : m)),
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
        }
      });
    }
  }, []);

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
        if (!result.ok && deleted) {
          // 실패 시 메시지 복원
          setMessages((prev) => {
            if (prev.some((m) => m.id === messageId)) return prev;
            return [deleted!, ...prev].sort((a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
          });
        }
      });
    }
  }, []);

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

  // 소켓 재연결 시 실패한 메시지 자동 재전송 (오프라인 큐)
  useEffect(() => {
    const s = socketRef.current;
    if (!s) return;

    function handleReconnect() {
      const failed = messagesRef.current.filter((m) => m.id.startsWith('failed-'));
      if (failed.length === 0) return;
      // 오래된 순으로 재전송 (배열은 최신순이라 reverse). rate limit 우회 — 큐 burst가 트리거하지 않게.
      [...failed].reverse().forEach((m) => {
        setMessages((prev) => prev.filter((x) => x.id !== m.id));
        sendMessage(m.content, m.attachments, { bypassRateLimit: true });
      });
    }

    s.on('connect', handleReconnect);
    return () => { s.off('connect', handleReconnect); };
  }, [sendMessage]);

  return { messages, isLoading, hasMore, loadMore, sendMessage, editMessage, deleteMessage, retryMessage, dismissFailedMessage };
}
