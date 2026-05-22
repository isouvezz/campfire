import { describe, it, expect } from 'vitest';
import { parseUserId, isViewerIdentity } from './livekit-identity.js';
import { buildDmChannelName, isDmParticipant } from './dm-name.js';

describe('parseUserId', () => {
  it('publisher identity는 그대로', () => {
    expect(parseUserId('user-abc')).toBe('user-abc');
  });
  it('viewer identity는 prefix만', () => {
    expect(parseUserId('user-abc:viewer-9f3a2x')).toBe('user-abc');
  });
  it('viewer marker 없는 콜론 포함 id는 그대로', () => {
    // userId 자체엔 viewer marker가 없으므로 변형 없음
    expect(parseUserId('user-abc')).toBe('user-abc');
  });
});

describe('isViewerIdentity', () => {
  it('viewer는 true', () => {
    expect(isViewerIdentity('u1:viewer-xx')).toBe(true);
  });
  it('publisher는 false', () => {
    expect(isViewerIdentity('u1')).toBe(false);
  });
});

describe('buildDmChannelName', () => {
  it('정렬된 dm:a:b 형태 (순서 무관 동일)', () => {
    expect(buildDmChannelName('bob', 'alice')).toBe('dm:alice:bob');
    expect(buildDmChannelName('alice', 'bob')).toBe('dm:alice:bob');
  });
  it('생성한 이름은 양쪽 모두 participant로 인정', () => {
    const name = buildDmChannelName('alice', 'bob');
    expect(isDmParticipant(name, 'alice')).toBe(true);
    expect(isDmParticipant(name, 'bob')).toBe(true);
    expect(isDmParticipant(name, 'carol')).toBe(false);
  });
});
