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

import { registerPresenceHandlers, prunePresenceSockets, _resetPresenceForTests } from './presence-handler.js';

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

describe('prunePresenceSockets — 죽은 소켓 슬롯 프루닝', () => {
  beforeEach(() => { _resetPresenceForTests(); dbStatus.value = 'ONLINE'; vi.clearAllMocks(); });

  function makeIoWithSockets(connected: Map<string, unknown>) {
    return { emit: vi.fn(), sockets: { sockets: connected } } as unknown as
      Parameters<typeof prunePresenceSockets>[0] & { emit: ReturnType<typeof vi.fn> };
  }

  it('좀비 ONLINE 소켓 제거 후 라이브 IDLE로 정정(online-wins 고착 해소)', async () => {
    const connected = new Map<string, unknown>();
    const io = makeIoWithSockets(connected);
    const zombie = makeSocket('u9', 'zombie');
    const live = makeSocket('u9', 'live');
    connected.set('zombie', zombie.socket);
    connected.set('live', live.socket);
    registerPresenceHandlers(io, zombie.socket as never);
    registerPresenceHandlers(io, live.socket as never);
    await tick();
    await live.fire('user:status:update', { status: 'IDLE', auto: true });
    // devices {zombie: ONLINE, live: IDLE} → effective ONLINE(online wins). 좀비가 비정상 종료(연결목록서 제거).
    io.emit.mockClear();
    connected.delete('zombie');
    await prunePresenceSockets(io);
    const updates = presenceUpdates(io).filter((u) => u.userId === 'u9');
    expect(updates[updates.length - 1]?.status).toBe('idle');
  });

  it('모든 소켓이 살아있으면 no-op(broadcast 없음)', async () => {
    const connected = new Map<string, unknown>();
    const io = makeIoWithSockets(connected);
    const A = makeSocket('u10', 'a');
    const B = makeSocket('u10', 'b');
    connected.set('a', A.socket);
    connected.set('b', B.socket);
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    await tick();
    io.emit.mockClear();
    await prunePresenceSockets(io);
    expect(presenceUpdates(io).length).toBe(0);
  });

  it('전 소켓이 죽으면 offline broadcast + 엔트리 제거(ONLINE 폴백 방지·husk 누수 방지)', async () => {
    const connected = new Map<string, unknown>();
    const io = makeIoWithSockets(connected);
    const A = makeSocket('u11', 'a');
    connected.set('a', A.socket);
    registerPresenceHandlers(io, A.socket as never);
    await tick();
    io.emit.mockClear();
    connected.delete('a'); // 유일 소켓이 비정상 종료(disconnect 누락)
    await prunePresenceSockets(io);
    const updates = presenceUpdates(io).filter((u) => u.userId === 'u11');
    expect(updates[updates.length - 1]?.status).toBe('offline');
    // 엔트리 제거됨 → 두 번째 prune은 아무것도 안 함
    io.emit.mockClear();
    await prunePresenceSockets(io);
    expect(presenceUpdates(io).filter((u) => u.userId === 'u11').length).toBe(0);
  });

  it('수동 DND override는 죽은 슬롯 프루닝 후에도 보존(스퓨리어스 broadcast 없음)', async () => {
    const connected = new Map<string, unknown>();
    const io = makeIoWithSockets(connected);
    dbStatus.value = 'DND'; // connect DB 로드 시 override=DND 복원
    const A = makeSocket('u12', 'a');
    const B = makeSocket('u12', 'b');
    connected.set('a', A.socket);
    connected.set('b', B.socket);
    registerPresenceHandlers(io, A.socket as never);
    registerPresenceHandlers(io, B.socket as never);
    await tick();
    io.emit.mockClear();
    connected.delete('a'); // a 죽음, b 라이브 — override=DND라 effective 불변
    await prunePresenceSockets(io);
    expect(presenceUpdates(io).filter((u) => u.userId === 'u12').length).toBe(0);
  });
});
