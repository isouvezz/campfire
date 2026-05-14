import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock은 file 최상단으로 hoist되므로 vi.hoisted로 mock 객체를 함께 끌어올린다.
const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    recording: {
      upsert: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

vi.mock('@/lib/audit', () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));

vi.mock('livekit-server-sdk', () => ({
  WebhookReceiver: class {
    async receive(body: string) { return JSON.parse(body); }
  },
}));

vi.mock('@/lib/env', () => ({
  env: {
    livekit: {
      apiKey: () => 'test-key',
      apiSecret: () => 'test-secret',
    },
  },
}));

import { POST } from '../route';
import { RecordingStatus } from '@prisma/client';

function makeReq(payload: unknown): Request {
  return new Request('http://localhost/api/v1/livekit/webhook', {
    method: 'POST',
    headers: { authorization: 'fake', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

describe('webhook recording sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.recording.findUnique.mockResolvedValue(null);
  });

  it('egress_started → Recording.upsert(STARTING) for class room', async () => {
    const req = makeReq({
      event: 'egress_started',
      egressInfo: {
        egressId: 'eg-1',
        roomName: 'class-abc-123',
        startedAt: '1714900000000000000', // ns
      },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { egressId: 'eg-1' },
        create: expect.objectContaining({
          egressId: 'eg-1',
          classId: 'abc-123',
          roomName: 'class-abc-123',
          status: RecordingStatus.STARTING,
        }),
        update: {},
      }),
    );
  });

  it('non-class room (예: dm-XYZ) skip — 화상 강의가 아님', async () => {
    const req = makeReq({
      event: 'egress_started',
      egressInfo: { egressId: 'eg-2', roomName: 'dm-XYZ', startedAt: '1714900000000000000' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).not.toHaveBeenCalled();
  });

  it('lounge 룸(class-c1-lounge) egress_started → Recording.upsert 호출 안 함', async () => {
    const req = makeReq({
      event: 'egress_started',
      egressInfo: { egressId: 'eg-lounge', roomName: 'class-c1-lounge', startedAt: '1714900000000000000' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).not.toHaveBeenCalled();
  });

  it('egress_updated EGRESS_ACTIVE → updateMany ACTIVE (ABORTED 보호)', async () => {
    const req = makeReq({
      event: 'egress_updated',
      egressInfo: { egressId: 'eg-1', roomName: 'class-abc', status: 'EGRESS_ACTIVE' },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.updateMany).toHaveBeenCalledWith({
      where: { egressId: 'eg-1', NOT: { status: RecordingStatus.ABORTED } },
      data: { status: RecordingStatus.ACTIVE },
    });
  });

  it('egress_ended EGRESS_COMPLETE(string) → COMPLETED', async () => {
    const req = makeReq({
      event: 'egress_ended',
      egressInfo: {
        egressId: 'eg-1',
        roomName: 'class-abc',
        status: 'EGRESS_COMPLETE',
        startedAt: '1714900000000000000',
        endedAt: '1714903600000000000',
        fileResults: [{ filename: 'recordings/abc/foo.mp4', size: 12345 }],
      },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          status: RecordingStatus.COMPLETED,
          fileKey: 'recordings/abc/foo.mp4',
        }),
      }),
    );
  });

  it('egress_ended status=3 (protobuf number) → COMPLETED', async () => {
    // protobuf-es는 enum을 number로 직렬화. EGRESS_COMPLETE = 3.
    const req = makeReq({
      event: 'egress_ended',
      egressInfo: {
        egressId: 'eg-2',
        roomName: 'class-abc',
        status: 3,
        startedAt: '1714900000000000000',
        endedAt: '1714903600000000000',
        fileResults: [{ filename: 'recordings/abc/foo.mp4', size: 12345 }],
      },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          status: RecordingStatus.COMPLETED,
          fileKey: 'recordings/abc/foo.mp4',
        }),
      }),
    );
  });

  it('egress_ended after admin abort marker → status=ABORTED 유지', async () => {
    mockPrisma.recording.findUnique.mockResolvedValue({ status: RecordingStatus.ABORTED });
    const req = makeReq({
      event: 'egress_ended',
      egressInfo: {
        egressId: 'eg-1',
        roomName: 'class-abc',
        status: 'EGRESS_COMPLETE',
        startedAt: '1714900000000000000',
        endedAt: '1714903600000000000',
        fileResults: [{ filename: 'recordings/abc/foo.mp4', size: 100 }],
      },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({ status: RecordingStatus.ABORTED }),
      }),
    );
  });

  it('egress_ended EGRESS_FAILED → status=FAILED + errorReason', async () => {
    const req = makeReq({
      event: 'egress_ended',
      egressInfo: {
        egressId: 'eg-1',
        roomName: 'class-abc',
        status: 'EGRESS_FAILED',
        startedAt: '1714900000000000000',
        endedAt: '1714900100000000000',
        error: 'Chrome crashed',
      },
    });
    await POST(req as unknown as Parameters<typeof POST>[0]);
    expect(mockPrisma.recording.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: expect.objectContaining({
          status: RecordingStatus.FAILED,
          errorReason: 'Chrome crashed',
        }),
      }),
    );
  });
});
