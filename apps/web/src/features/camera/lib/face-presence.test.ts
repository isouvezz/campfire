import { describe, it, expect } from 'vitest';
import { decideFacePresenceAction, FACE_AWAY_MS } from './face-presence';

describe('decideFacePresenceAction', () => {
  it('dnd/invisible은 자동 전환 안 함', () => {
    expect(decideFacePresenceAction(true, 'dnd', 0)).toBeNull();
    expect(decideFacePresenceAction(false, 'invisible', FACE_AWAY_MS + 1)).toBeNull();
  });

  it('facePresent null이면 무동작(활동 기반에 위임)', () => {
    expect(decideFacePresenceAction(null, 'online', 0)).toBeNull();
    expect(decideFacePresenceAction(null, 'idle', FACE_AWAY_MS + 1)).toBeNull();
  });

  it('얼굴 감지 → online (이미 online이면 null)', () => {
    expect(decideFacePresenceAction(true, 'idle', 0)).toBe('ONLINE');
    expect(decideFacePresenceAction(true, 'online', 0)).toBeNull();
  });

  it('얼굴 미감지 1분 미만 → null', () => {
    expect(decideFacePresenceAction(false, 'online', 0)).toBeNull();
    expect(decideFacePresenceAction(false, 'online', FACE_AWAY_MS - 1)).toBeNull();
  });

  it('얼굴 미감지 1분 이상 → IDLE (이미 idle이면 null)', () => {
    expect(decideFacePresenceAction(false, 'online', FACE_AWAY_MS)).toBe('IDLE');
    expect(decideFacePresenceAction(false, 'idle', FACE_AWAY_MS + 5000)).toBeNull();
  });
});
