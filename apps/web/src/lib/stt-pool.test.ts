/**
 * stt-pool 순수 함수 단위 테스트.
 *
 * Redis 의존 함수(allocateSlot, releaseSlot 등)는 ioredis-mock 또는 통합 테스트로
 * Phase 2에서 커버. PoC 단계는 env 파싱과 시그니처 검증만.
 *
 * env 조작은 vi.stubEnv만 사용 — process.env 직접 참조는 ESLint 금지.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

async function loadFresh(): Promise<typeof import('./stt-pool')> {
  vi.resetModules();
  return import('./stt-pool');
}

describe('parsePoolFromEnv', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('빈 풀 — 빈 배열', async () => {
    vi.stubEnv('STT_DAGLO_POOL', '');
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([]);
  });

  it('"[]" — 빈 배열', async () => {
    vi.stubEnv('STT_DAGLO_POOL', '[]');
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([]);
  });

  it('유효한 단일 인스턴스', async () => {
    vi.stubEnv(
      'STT_DAGLO_POOL',
      JSON.stringify([{ id: 'daglo-1', url: 'ws://daglo-1:2700/daglo-1', maxSlots: 3 }]),
    );
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([
      { id: 'daglo-1', url: 'ws://daglo-1:2700/daglo-1', maxSlots: 3 },
    ]);
  });

  it('maxSlots 미지정 — default 3', async () => {
    vi.stubEnv('STT_DAGLO_POOL', JSON.stringify([{ id: 'd1', url: 'ws://d1' }]));
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([{ id: 'd1', url: 'ws://d1', maxSlots: 3 }]);
  });

  it('id 또는 url 누락 항목은 무시', async () => {
    vi.stubEnv(
      'STT_DAGLO_POOL',
      JSON.stringify([
        { id: 'd1', url: 'ws://d1', maxSlots: 3 },
        { id: 'd2' },
        { url: 'ws://d3' },
        { id: 'd4', url: 'ws://d4', maxSlots: 0 },
        { id: 'd5', url: 'ws://d5', maxSlots: 2 },
      ]),
    );
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([
      { id: 'd1', url: 'ws://d1', maxSlots: 3 },
      { id: 'd5', url: 'ws://d5', maxSlots: 2 },
    ]);
  });

  it('JSON parse 실패 — 빈 배열', async () => {
    vi.stubEnv('STT_DAGLO_POOL', '{invalid json}');
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([]);
  });

  it('배열이 아닌 객체 — 빈 배열', async () => {
    vi.stubEnv('STT_DAGLO_POOL', JSON.stringify({ id: 'd1' }));
    const { parsePoolFromEnv } = await loadFresh();
    expect(parsePoolFromEnv()).toEqual([]);
  });
});

describe('verifyCallbackSignature', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('secret 미설정 + dev — fail-open (true)', async () => {
    vi.stubEnv('STT_CALLBACK_SECRET', '');
    vi.stubEnv('NODE_ENV', 'development');
    const { verifyCallbackSignature } = await loadFresh();
    expect(verifyCallbackSignature('{}', null)).toBe(true);
  });

  it('secret 미설정 + production — reject (false)', async () => {
    vi.stubEnv('STT_CALLBACK_SECRET', '');
    vi.stubEnv('NODE_ENV', 'production');
    const { verifyCallbackSignature } = await loadFresh();
    expect(verifyCallbackSignature('{}', null)).toBe(false);
  });

  it('secret 설정 + signature 누락 — reject', async () => {
    vi.stubEnv('STT_CALLBACK_SECRET', 'topsecret');
    vi.stubEnv('NODE_ENV', 'production');
    const { verifyCallbackSignature } = await loadFresh();
    expect(verifyCallbackSignature('{"ok":true}', null)).toBe(false);
  });

  it('secret 설정 + 올바른 signature — accept', async () => {
    vi.stubEnv('STT_CALLBACK_SECRET', 'topsecret');
    vi.stubEnv('NODE_ENV', 'production');
    const { verifyCallbackSignature } = await loadFresh();
    const { createHash } = await import('node:crypto');
    const body = '{"ok":true}';
    const sig = createHash('sha256').update(`topsecret:${body}`).digest('hex');
    expect(verifyCallbackSignature(body, sig)).toBe(true);
  });

  it('secret 설정 + 잘못된 signature — reject', async () => {
    vi.stubEnv('STT_CALLBACK_SECRET', 'topsecret');
    vi.stubEnv('NODE_ENV', 'production');
    const { verifyCallbackSignature } = await loadFresh();
    expect(verifyCallbackSignature('{"ok":true}', 'wrongsig')).toBe(false);
  });
});
