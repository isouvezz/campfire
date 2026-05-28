import type { MessageDto } from '@campfire/shared';
import { describe, expect, it } from 'vitest';
import {
  FAILED_ID_PREFIX,
  MAX_MESSAGES,
  RATE_LIMIT_PER_MINUTE,
  RATE_LIMIT_PER_SECOND,
  RATE_LIMIT_TOAST_MESSAGE,
  TEMP_ID_PREFIX,
  buildOptimisticAttachments,
  buildOptimisticMessage,
  checkSendRateLimit,
  isFailedMessageId,
  isMentionForUser,
  isOptimisticMessageId,
  isStableMessageId,
  makeFailedId,
  makeTempId,
  pruneSendTimestamps,
  trimMessages,
} from './_lib';

describe('id prefix predicates', () => {
  it('TEMP_ID_PREFIX is the literal "temp-"', () => {
    expect(TEMP_ID_PREFIX).toBe('temp-');
  });

  it('FAILED_ID_PREFIX is the literal "failed-"', () => {
    expect(FAILED_ID_PREFIX).toBe('failed-');
  });

  it('isOptimisticMessageId only matches the temp- prefix, not failed-', () => {
    expect(isOptimisticMessageId('temp-1234567890')).toBe(true);
    expect(isOptimisticMessageId('failed-temp-1')).toBe(false);
    expect(isOptimisticMessageId('msg-abc')).toBe(false);
    expect(isOptimisticMessageId('')).toBe(false);
  });

  it('isFailedMessageId only matches the failed- prefix, not temp-', () => {
    expect(isFailedMessageId('failed-temp-1')).toBe(true);
    expect(isFailedMessageId('temp-9')).toBe(false);
    expect(isFailedMessageId('msg-abc')).toBe(false);
  });

  it('isStableMessageId returns true for confirmed (non-temp/non-failed) ids', () => {
    expect(isStableMessageId('msg-abc')).toBe(true);
    expect(isStableMessageId('temp-1')).toBe(false);
    expect(isStableMessageId('failed-temp-1')).toBe(false);
  });
});

describe('makeTempId / makeFailedId', () => {
  it('makeTempId emits temp-${ms}', () => {
    expect(makeTempId(1700000000000)).toBe('temp-1700000000000');
  });

  it('makeTempId without arg uses Date.now()', () => {
    const id = makeTempId();
    expect(id.startsWith(TEMP_ID_PREFIX)).toBe(true);
    expect(Number.parseInt(id.slice(TEMP_ID_PREFIX.length), 10)).toBeGreaterThan(0);
  });

  it('makeFailedId wraps a temp id', () => {
    expect(makeFailedId('temp-1')).toBe('failed-temp-1');
  });

  it('makeFailedId still produces a failed- id even when input does not start with temp- (defensive fallback so retry flow does not die)', () => {
    expect(makeFailedId('weird-id')).toBe('failed-weird-id');
    expect(isFailedMessageId(makeFailedId('weird-id'))).toBe(true);
  });
});

describe('trimMessages', () => {
  function buildMsg(id: string): MessageDto {
    return {
      id,
      channelId: 'c1',
      userId: 'u1',
      userName: 'Alice',
      content: 'hi',
      createdAt: '2026-05-09T01:00:00.000Z',
      updatedAt: '2026-05-09T01:00:00.000Z',
    } as MessageDto;
  }

  it('returns the same reference when length is below the cap (no needless setState)', () => {
    const arr = [buildMsg('a'), buildMsg('b')];
    expect(trimMessages(arr, 5)).toBe(arr);
  });

  it('returns the same reference when length equals cap exactly (boundary)', () => {
    const arr = [buildMsg('a'), buildMsg('b'), buildMsg('c')];
    expect(trimMessages(arr, 3)).toBe(arr);
  });

  it('keeps the freshest items (newest-first array convention) when over cap', () => {
    const arr = [buildMsg('a'), buildMsg('b'), buildMsg('c'), buildMsg('d')];
    const out = trimMessages(arr, 2);
    expect(out.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('default cap is MAX_MESSAGES', () => {
    expect(MAX_MESSAGES).toBe(500);
    const arr: MessageDto[] = Array.from({ length: 501 }, (_, i) => buildMsg(`m${i}`));
    expect(trimMessages(arr).length).toBe(500);
  });
});

describe('pruneSendTimestamps', () => {
  it('drops timestamps older than the 60s sliding window by default', () => {
    const now = 1_000_000_000;
    const ts = [now - 70_000, now - 30_000, now - 1_000];
    expect(pruneSendTimestamps(ts, now)).toEqual([now - 30_000, now - 1_000]);
  });

  it('does not mutate the input', () => {
    const ts = [1, 2, 3];
    const snapshot = [...ts];
    pruneSendTimestamps(ts, 1_000_000_000);
    expect(ts).toEqual(snapshot);
  });

  it('respects custom windowMs override', () => {
    const now = 1_000;
    expect(pruneSendTimestamps([0, 500, 999], now, 600)).toEqual([500, 999]);
  });

  it('keeps a timestamp at the strict boundary (now - t < windowMs)', () => {
    const now = 1_000;
    // 정확히 windowMs 이전은 drop, 1ms 안쪽은 keep
    expect(pruneSendTimestamps([now - 1_000], now, 1_000)).toEqual([]);
    expect(pruneSendTimestamps([now - 999], now, 1_000)).toEqual([now - 999]);
  });
});

describe('checkSendRateLimit', () => {
  it('allows sends under both per-second and per-minute caps and returns appended timestamps', () => {
    const now = 1_000_000_000;
    const result = checkSendRateLimit([now - 30_000], now);
    expect(result.allowed).toBe(true);
    if (!result.allowed) throw new Error('expected allowed');
    expect(result.timestamps[result.timestamps.length - 1]).toBe(now);
  });

  it('rejects with reason="second" when last 1s already at the per-second cap', () => {
    const now = 1_000_000_000;
    const ts = [now - 200, now - 100, now - 50];
    const result = checkSendRateLimit(ts, now);
    expect(result).toEqual({
      allowed: false,
      reason: 'second',
      message: RATE_LIMIT_TOAST_MESSAGE,
    });
  });

  it('rejects with reason="minute" when minute window full but last 1s under cap', () => {
    const now = 1_000_000_000;
    // 30 timestamps: 28 spread across 5-30s ago, 0 within last 1s
    const ts = Array.from({ length: 30 }, (_, i) => now - 5_000 - i * 1_000);
    const result = checkSendRateLimit(ts, now);
    expect(result).toEqual({
      allowed: false,
      reason: 'minute',
      message: RATE_LIMIT_TOAST_MESSAGE,
    });
  });

  it('prunes stale timestamps before deciding (60s+ ones do not count toward minute cap)', () => {
    const now = 1_000_000_000;
    const ts = Array.from({ length: 30 }, (_, i) => now - 70_000 - i);
    // 모두 60s 이상 오래됨 — 정리 후 0개라 allowed
    const result = checkSendRateLimit(ts, now);
    expect(result.allowed).toBe(true);
  });

  it('returns "second" when both caps would simultaneously trip (per-second is more diagnostic)', () => {
    const now = 1_000_000_000;
    // 30 timestamps within last 1s — both caps tripped
    const ts = Array.from({ length: 30 }, (_, i) => now - i);
    const result = checkSendRateLimit(ts, now);
    expect(result).toMatchObject({ allowed: false, reason: 'second' });
  });

  it('respects custom caps via per-second/per-minute overrides', () => {
    const now = 1_000_000_000;
    // 1초 cap을 1로 줄이면 last 1s에 1개만 있어도 reject
    const result = checkSendRateLimit([now - 100], now, 1);
    expect(result).toMatchObject({ allowed: false, reason: 'second' });
  });

  it('exposes module-level cap defaults that match the documented policy', () => {
    expect(RATE_LIMIT_PER_SECOND).toBe(3);
    expect(RATE_LIMIT_PER_MINUTE).toBe(30);
  });

  it('toast message references the documented policy thresholds', () => {
    expect(RATE_LIMIT_TOAST_MESSAGE).toContain('1초 3건');
    expect(RATE_LIMIT_TOAST_MESSAGE).toContain('분당 30건');
  });

  it('does not mutate the input timestamps array on allowed result', () => {
    const ts = [1, 2, 3];
    const snapshot = [...ts];
    const result = checkSendRateLimit(ts, 1_000_000_000);
    expect(ts).toEqual(snapshot);
    if (result.allowed) {
      expect(result.timestamps).not.toBe(ts);
    }
  });
});

describe('buildOptimisticAttachments', () => {
  it('returns undefined for missing/empty attachments', () => {
    expect(buildOptimisticAttachments('temp-1')).toBeUndefined();
    expect(buildOptimisticAttachments('temp-1', [])).toBeUndefined();
  });

  it('assigns indexed temp ids and preserves all input fields verbatim', () => {
    const out = buildOptimisticAttachments('temp-42', [
      { fileName: 'a.png', fileSize: 100, mimeType: 'image/png', url: '/u/a' },
      { fileName: 'b.pdf', fileSize: 200, mimeType: 'application/pdf', url: '/u/b' },
    ]);
    expect(out).toEqual([
      { id: 'temp-42-att-0', fileName: 'a.png', fileSize: 100, mimeType: 'image/png', url: '/u/a' },
      { id: 'temp-42-att-1', fileName: 'b.pdf', fileSize: 200, mimeType: 'application/pdf', url: '/u/b' },
    ]);
  });

  it('does not mutate input attachments', () => {
    const input = [{ fileName: 'a.png', fileSize: 1, mimeType: 'image/png', url: '/u/a' }];
    const snapshot = [...input];
    buildOptimisticAttachments('temp-1', input);
    expect(input).toEqual(snapshot);
  });
});

describe('buildOptimisticMessage', () => {
  const baseArgs = {
    tempId: 'temp-9',
    channelId: 'c1',
    content: 'hello',
    isoNow: '2026-05-09T01:23:45.000Z',
  } as const;

  it('produces the temp id, channel, and content with a single shared timestamp', () => {
    const msg = buildOptimisticMessage({
      ...baseArgs,
      sender: { id: 'u1', name: 'Alice', role: 'STUDENT' },
    });
    expect(msg.id).toBe('temp-9');
    expect(msg.channelId).toBe('c1');
    expect(msg.content).toBe('hello');
    expect(msg.userId).toBe('u1');
    expect(msg.userName).toBe('Alice');
    expect(msg.userRole).toBe('STUDENT');
    expect(msg.createdAt).toBe('2026-05-09T01:23:45.000Z');
    expect(msg.updatedAt).toBe('2026-05-09T01:23:45.000Z');
    expect(msg.createdAt).toBe(msg.updatedAt);
  });

  it('falls back to empty userId/userName when sender is undefined (server ack will fix)', () => {
    const msg = buildOptimisticMessage(baseArgs);
    expect(msg.userId).toBe('');
    expect(msg.userName).toBe('');
    expect(msg.userRole).toBeUndefined();
  });

  it('falls back to empty strings even when sender object exists with missing id/name', () => {
    const msg = buildOptimisticMessage({ ...baseArgs, sender: {} });
    expect(msg.userId).toBe('');
    expect(msg.userName).toBe('');
  });

  it('omits attachments field when no attachments supplied', () => {
    const msg = buildOptimisticMessage(baseArgs);
    expect(msg.attachments).toBeUndefined();
  });

  it('attaches optimistic attachments with indexed temp ids when supplied', () => {
    const msg = buildOptimisticMessage({
      ...baseArgs,
      attachments: [{ fileName: 'a.png', fileSize: 100, mimeType: 'image/png', url: '/u/a' }],
    });
    expect(msg.attachments).toEqual([
      { id: 'temp-9-att-0', fileName: 'a.png', fileSize: 100, mimeType: 'image/png', url: '/u/a' },
    ]);
  });

  it('createdAt === updatedAt invariant — preventing 1ms-drift "(수정됨)" race', () => {
    const msg = buildOptimisticMessage(baseArgs);
    // 같은 isoNow 인자라 두 필드가 byte-equal한지 검증
    expect(msg.createdAt).toBe(msg.updatedAt);
  });
});

describe('isMentionForUser', () => {
  it('DM 메시지는 항상 카운트', () => {
    expect(isMentionForUser({ isDirectMessage: true }, 'me')).toBe(true);
    expect(isMentionForUser({ isDirectMessage: true }, null)).toBe(true);
  });

  it('@all(mentionsEveryone)이면 카운트', () => {
    expect(isMentionForUser({ mentionsEveryone: true }, 'me')).toBe(true);
  });

  it('mentionedUserIds에 내 id 포함 시 카운트', () => {
    expect(isMentionForUser({ mentionedUserIds: ['a', 'me', 'b'] }, 'me')).toBe(true);
  });

  it('mentionedUserIds에 내 id 없으면 false', () => {
    expect(isMentionForUser({ mentionedUserIds: ['a', 'b'] }, 'me')).toBe(false);
  });

  it('멘션 신호 없으면 false (일반 메시지)', () => {
    expect(isMentionForUser({}, 'me')).toBe(false);
    expect(isMentionForUser({ mentionedUserIds: [] }, 'me')).toBe(false);
  });

  it('currentUserId 없으면 멘션 목록 검사 안 함(DM/@all만 true)', () => {
    expect(isMentionForUser({ mentionedUserIds: ['me'] }, null)).toBe(false);
    expect(isMentionForUser({ mentionedUserIds: ['me'] }, undefined)).toBe(false);
  });
});
