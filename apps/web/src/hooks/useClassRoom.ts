'use client';

import { useEffect } from 'react';
import type { Socket } from 'socket.io-client';

/**
 * Phase 4b: monitoring summary broadcast 수신을 위해 class:<classId> room을 join.
 *
 * - classId 변경 시 이전 room을 leave + 새 room join (effect cleanup).
 * - socket 또는 classId가 null이면 no-op.
 * - 서버 측 handler는 apps/api `presence-handler.ts` 참조.
 */
export function useClassRoom(socket: Socket | null, classId: string | null): void {
  useEffect(() => {
    if (!socket || !classId) return;
    const s = socket;
    const id = classId;
    s.emit('class:room:join', { classId: id });

    // reconnect 시 서버 소켓이 교체되므로 class:<classId> room 재가입 필요.
    // useSocket의 connect 핸들러는 chat:channels만 재가입하므로 여기서 직접 처리.
    function handleReconnect() {
      s.emit('class:room:join', { classId: id });
    }
    s.on('connect', handleReconnect);

    return () => {
      s.off('connect', handleReconnect);
      s.emit('class:room:leave', { classId: id });
    };
  }, [socket, classId]);
}
