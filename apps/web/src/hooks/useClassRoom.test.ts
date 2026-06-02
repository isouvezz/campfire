// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Socket } from 'socket.io-client';
import { useClassRoom } from './useClassRoom';

function makeSocket(): Pick<Socket, 'emit' | 'on' | 'off'> & {
  emit: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
  off: ReturnType<typeof vi.fn>;
} {
  // on/off: 훅이 reconnect 재가입용으로 s.on('connect')/s.off를 호출하므로 mock에 포함.
  return { emit: vi.fn(), on: vi.fn(), off: vi.fn() } as Pick<Socket, 'emit' | 'on' | 'off'> & {
    emit: ReturnType<typeof vi.fn>;
    on: ReturnType<typeof vi.fn>;
    off: ReturnType<typeof vi.fn>;
  };
}

describe('useClassRoom', () => {
  it('마운트 시 class:room:join을 emit한다', () => {
    const socket = makeSocket();
    renderHook(() => useClassRoom(socket as unknown as Socket, 'class-1'));
    expect(socket.emit).toHaveBeenCalledWith('class:room:join', { classId: 'class-1' });
  });

  it('unmount 시 class:room:leave를 emit한다', () => {
    const socket = makeSocket();
    const { unmount } = renderHook(() =>
      useClassRoom(socket as unknown as Socket, 'class-1'),
    );
    socket.emit.mockClear();
    unmount();
    expect(socket.emit).toHaveBeenCalledWith('class:room:leave', { classId: 'class-1' });
  });
});
