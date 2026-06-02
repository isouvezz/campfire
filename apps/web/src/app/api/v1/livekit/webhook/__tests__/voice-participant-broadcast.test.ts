import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock은 file 최상단으로 hoist되므로 vi.hoisted로 mock 객체를 함께 끌어올린다.
const { mockPrisma, mockEmit } = vi.hoisted(() => ({
  mockPrisma: {
    user: { findUnique: vi.fn() },
    voiceParticipant: { deleteMany: vi.fn() },
    dwellSession: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  },
  mockEmit: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/socket-emitter', () => ({ emitVoiceParticipantChanged: mockEmit }));

vi.mock('livekit-server-sdk', () => ({
  TrackSource: {},
  WebhookReceiver: class {
    async receive(body: string) { return JSON.parse(body); }
  },
}));

vi.mock('@/lib/env', () => ({
  env: {
    livekit: { apiKey: () => 'test-key', apiSecret: () => 'test-secret' },
    // route가 room_finished 처리 중 env.stt.enabled를 참조 — 미정의 시 undefined.enabled로 throw.
    stt: { enabled: 'false' },
  },
}));

import { POST } from '../route';

function makeReq(payload: unknown): Request {
  return new Request('http://localhost/api/v1/livekit/webhook', {
    method: 'POST',
    headers: { authorization: 'fake', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

describe('webhook voice participant broadcast', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.user.findUnique.mockResolvedValue(null);
    mockPrisma.voiceParticipant.deleteMany.mockResolvedValue({ count: 1 });
    mockPrisma.dwellSession.findFirst.mockResolvedValue(null);
    mockPrisma.dwellSession.updateMany.mockResolvedValue({ count: 0 });
  });

  it('participant_left (voice 룸) → emitVoiceParticipantChanged(channelId)', async () => {
    const req = makeReq({
      event: 'participant_left',
      room: { name: 'voice-ch-1' },
      participant: { identity: 'user-1' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    // DB cleanup이 먼저 일어난 뒤 broadcast (관찰자가 최신 상태 refetch)
    expect(mockPrisma.voiceParticipant.deleteMany).toHaveBeenCalledWith({
      where: { channelId: 'ch-1', userId: 'user-1' },
    });
    expect(mockEmit).toHaveBeenCalledTimes(1);
    expect(mockEmit).toHaveBeenCalledWith('ch-1');
  });

  it('room_finished (voice 룸) → emitVoiceParticipantChanged(channelId)', async () => {
    const req = makeReq({
      event: 'room_finished',
      room: { name: 'voice-ch-2' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.voiceParticipant.deleteMany).toHaveBeenCalledWith({ where: { channelId: 'ch-2' } });
    expect(mockEmit).toHaveBeenCalledWith('ch-2');
  });

  it('participant_joined (voice 룸) → emitVoiceParticipantChanged(channelId) (입장 누락 보강)', async () => {
    const req = makeReq({
      event: 'participant_joined',
      room: { name: 'voice-ch-3' },
      participant: { identity: 'user-2' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockEmit).toHaveBeenCalledWith('ch-3');
  });

  it('voice 룸이 아니면(class 강의 룸) broadcast 안 함', async () => {
    const req = makeReq({
      event: 'participant_left',
      room: { name: 'class-abc' },
      participant: { identity: 'user-1' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockEmit).not.toHaveBeenCalled();
  });
});
