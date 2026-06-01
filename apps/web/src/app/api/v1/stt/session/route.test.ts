import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/env', () => ({ env: { stt: { enabled: 'true' } } }));
vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findFirst: vi.fn() },
    channel: { findUnique: vi.fn() },
  },
}));
vi.mock('@/lib/stt-pool', () => ({ allocateSlot: vi.fn() }));
vi.mock('@/lib/system-settings', () => ({
  isSttEnabled: vi.fn(async () => true),
  getSttAllowedRoomKinds: vi.fn(async () => new Set(['video'])),
  isSttRecordStudents: vi.fn(async () => false),
}));

import { POST } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { allocateSlot } from '@/lib/stt-pool';
import { isSttRecordStudents } from '@/lib/system-settings';

function req(body: unknown): Request {
  return new Request('http://localhost/api/v1/stt/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const OK_ALLOCATION = {
  ok: true as const,
  allocation: {
    dagloId: 'daglo-1',
    url: 'wss://stt.example/daglo-1',
    sessionToken: 'tok-1',
    segmentSeq: 1,
    expiresAt: 1_700_000_000_000,
  },
};

describe('POST /api/v1/stt/session — 학생 녹화 게이트', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(allocateSlot).mockResolvedValue(OK_ALLOCATION as never);
    vi.mocked(isSttRecordStudents).mockResolvedValue(false);
  });

  it('401 — 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(req({ roomName: 'class-cls-1' }));
    expect(res.status).toBe(401);
  });

  it('403 — enrollment 없음(룸 접근 불가)', async () => {
    vi.mocked(prisma.enrollment.findFirst).mockResolvedValue(null as never);
    const res = await POST(req({ roomName: 'class-cls-1' }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe('FORBIDDEN');
  });

  it('403 STT_STUDENTS_DISABLED — 학생 + recordStudents=false', async () => {
    vi.mocked(prisma.enrollment.findFirst).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(isSttRecordStudents).mockResolvedValue(false);
    const res = await POST(req({ roomName: 'class-cls-1' }));
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error.code).toBe('STT_STUDENTS_DISABLED');
    expect(allocateSlot).not.toHaveBeenCalled();
  });

  it('200 — 학생 + recordStudents=true 면 허용', async () => {
    vi.mocked(prisma.enrollment.findFirst).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(isSttRecordStudents).mockResolvedValue(true);
    const res = await POST(req({ roomName: 'class-cls-1' }));
    expect(res.status).toBe(200);
    expect(allocateSlot).toHaveBeenCalledOnce();
  });

  it('200 — 강사(모더레이터)는 recordStudents=false여도 게이트 우회', async () => {
    vi.mocked(prisma.enrollment.findFirst).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isSttRecordStudents).mockResolvedValue(false);
    const res = await POST(req({ roomName: 'class-cls-1' }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.slotKey).toBe('cls-1');
    expect(isSttRecordStudents).not.toHaveBeenCalled(); // 모더레이터면 플래그 조회조차 안 함(단축평가)
  });
});
