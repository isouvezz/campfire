import { describe, it, expect, vi, beforeEach } from 'vitest';

// prisma·세션·heartbeat 목 — 핸들러는 이들에 의존하지만 테스트는 집계/broadcast 배선만 본다.
const dbStatus = { value: 'ONLINE' as string };
vi.mock('../lib/prisma.js', () => ({
  prisma: {
    user: {
      findUnique: vi.fn(async () => ({ status: dbStatus.value, statusMessage: null, statusEmoji: null })),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    enrollment: { findUnique: vi.fn(async () => ({ id: 'e1' })) },
  },
}));
vi.mock('../lib/activity-session.js', () => ({ closeAllForUser: vi.fn(async () => {}) }));
vi.mock('../lib/dwell-session.js', () => ({ closeAllForUser: vi.fn(async () => {}) }));
vi.mock('../lib/presence-heartbeat.js', () => ({ recordHeartbeat: vi.fn(async () => {}) }));

import { registerPresenceHandlers, _resetPresenceForTests } from './presence-handler.js';

type Handler = (...args: unknown[]) => unknown;

function makeIo() {
  return { emit: vi.fn() } as unknown as Parameters<typeof registerPresenceHandlers>[0] & { emit: ReturnType<typeof vi.fn> };
}

function makeSocket(userId: string, socketId: string, role = 'STUDENT') {
  const handlers = new Map<string, Handler>();
  const socket = {
    id: socketId,
    user: { id: userId, role },
    join: vi.fn(),
    leave: vi.fn(),
    emit: vi.fn(),
    on: (event: string, fn: Handler) => { handlers.set(event, fn); },
  };
  const fire = (event: string, data?: unknown) => handlers.get(event)?.(data);
  return { socket, fire };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

// io.emit 호출 중 presence:update의 (userId,status)만 추출
function presenceUpdates(io: { emit: ReturnType<typeof vi.fn> }) {
  return io.emit.mock.calls
    .filter((c) => c[0] === 'presence:update')
    .map((c) => ({ userId: (c[1] as { userId: string }).userId, status: (c[1] as { status: string }).status }));
}

describe('presence-handler 멀티 디바이스 집계', () => {
  beforeEach(() => { _resetPresenceForTests(); dbStatus.value = 'ONLINE'; vi.clearAllMocks(); });

  it('A=ONLINE, B가 IDLE을 반복 emit해도 유효상태 ONLINE 고정 → 추가 broadcast 없음(핑퐁 차단)', async () => {
    const io = makeIo();
    const A = makeSocket('u1', 'sockA');
    const B = makeSocket('u1', 'sockB');
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    await tick(); // connect DB 로드 + applyChange

    const baseline = presenceUpdates(io).filter((u) => u.userId === 'u1').length;

    // B가 IDLE을 100번 자동 emit (실제 버그의 핑퐁 시나리오)
    for (let i = 0; i < 100; i++) {
      await B.fire('user:status:update', { status: 'IDLE', auto: true });
    }
    const after = presenceUpdates(io).filter((u) => u.userId === 'u1');
    // A가 ONLINE인 한 집계는 ONLINE 고정 → IDLE 100번에도 broadcast 증가 없음
    expect(after.length).toBe(baseline);
    expect(after[after.length - 1]?.status).toBe('online');
  });

  it('수동 DND는 다른 기기가 ONLINE이어도 유지(override 우선)', async () => {
    const io = makeIo();
    const A = makeSocket('u2', 'sockA');
    const B = makeSocket('u2', 'sockB');
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    await tick();

    io.emit.mockClear();
    // A에서 수동 DND
    await A.fire('user:status:update', { status: 'DND' }); // auto 아님 = 수동
    let updates = presenceUpdates(io).filter((u) => u.userId === 'u2');
    expect(updates[updates.length - 1]?.status).toBe('dnd');

    // B가 자동 ONLINE을 emit해도 DND 유지(집계 불변 → broadcast 없음)
    io.emit.mockClear();
    await B.fire('user:status:update', { status: 'ONLINE', auto: true });
    updates = presenceUpdates(io).filter((u) => u.userId === 'u2');
    expect(updates.length).toBe(0); // 변화 없음
  });

  it('한 기기라도 INVISIBLE이면 offline로 broadcast', async () => {
    const io = makeIo();
    const A = makeSocket('u3', 'sockA');
    registerPresenceHandlers(io, A.socket as never);
    await tick();
    io.emit.mockClear();
    await A.fire('user:status:update', { status: 'INVISIBLE' });
    const updates = presenceUpdates(io).filter((u) => u.userId === 'u3');
    expect(updates[updates.length - 1]?.status).toBe('offline');
  });

  it('마지막 기기 disconnect 시 offline broadcast', async () => {
    const io = makeIo();
    const A = makeSocket('u4', 'sockA');
    registerPresenceHandlers(io, A.socket as never);
    await tick();
    io.emit.mockClear();
    await A.fire('disconnect');
    const updates = presenceUpdates(io).filter((u) => u.userId === 'u4');
    expect(updates[updates.length - 1]?.status).toBe('offline');
  });

  it('모든 기기(소켓)가 user 룸에 조인 — user-타깃 이벤트가 전 기기 도달(첫기기만 조인하던 잠재버그 수정)', () => {
    const io = makeIo();
    const A = makeSocket('u6', 'sockA');
    const B = makeSocket('u6', 'sockB');
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    expect(A.socket.join).toHaveBeenCalledWith('user:u6');
    expect(B.socket.join).toHaveBeenCalledWith('user:u6'); // 둘째 기기도 조인
  });

  it('두 기기 중 하나만 끊기면 offline 아님(남은 기기 기준 재집계)', async () => {
    const io = makeIo();
    const A = makeSocket('u5', 'sockA');
    const B = makeSocket('u5', 'sockB');
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    await tick();
    io.emit.mockClear();
    await A.fire('disconnect'); // A만 끊김, B 남음(ONLINE)
    const offlineUpdates = presenceUpdates(io).filter((u) => u.userId === 'u5' && u.status === 'offline');
    expect(offlineUpdates.length).toBe(0); // 남은 기기 ONLINE이라 offline 안 됨
  });
});
