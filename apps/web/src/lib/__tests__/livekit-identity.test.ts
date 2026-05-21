import { describe, it, expect } from 'vitest';
import { parseUserId, isViewerIdentity, buildViewerIdentity } from '../livekit-identity';

describe('parseUserId', () => {
  it('publisher identity → userId 그대로', () => {
    expect(parseUserId('user-abc')).toBe('user-abc');
  });

  it('viewer identity → userId 추출', () => {
    expect(parseUserId('user-abc:viewer-xyz123')).toBe('user-abc');
  });

  it('userId 자체가 콜론 포함이어도 첫 :viewer- 기준 split', () => {
    expect(parseUserId('user:weird:viewer-nonce')).toBe('user:weird');
  });

  it('빈 문자열은 그대로 빈 문자열', () => {
    expect(parseUserId('')).toBe('');
  });

  it('UUID 형식 userId', () => {
    const uuid = '70b96870-764f-4921-bade-84dd2c1887f8';
    expect(parseUserId(uuid)).toBe(uuid);
    expect(parseUserId(`${uuid}:viewer-abc`)).toBe(uuid);
  });
});

describe('isViewerIdentity', () => {
  it('viewer prefix면 true', () => {
    expect(isViewerIdentity('user-abc:viewer-xyz')).toBe(true);
  });

  it('publisher identity는 false', () => {
    expect(isViewerIdentity('user-abc')).toBe(false);
  });

  it('viewer 단어만 포함된 userId는 false (정확히 :viewer- 매칭)', () => {
    expect(isViewerIdentity('viewer-only-user')).toBe(false);
  });

  it('빈 문자열 false', () => {
    expect(isViewerIdentity('')).toBe(false);
  });
});

describe('buildViewerIdentity', () => {
  it('userId:viewer-{nonce} 형식 생성', () => {
    const id = buildViewerIdentity('user-abc');
    expect(id.startsWith('user-abc:viewer-')).toBe(true);
  });

  it('생성된 identity는 isViewerIdentity true + parseUserId 정확', () => {
    const id = buildViewerIdentity('user-xyz');
    expect(isViewerIdentity(id)).toBe(true);
    expect(parseUserId(id)).toBe('user-xyz');
  });

  it('같은 userId여도 매 호출 다른 identity (nonce 매번 다름)', () => {
    const a = buildViewerIdentity('user-1');
    const b = buildViewerIdentity('user-1');
    expect(a).not.toBe(b);
  });

  it('nonce 충분히 길어 충돌 가능성 낮음 (suffix 11자 이상)', () => {
    const id = buildViewerIdentity('u');
    const suffix = id.slice('u:viewer-'.length);
    expect(suffix.length).toBeGreaterThanOrEqual(11);
  });
});
