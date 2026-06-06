import { describe, it, expect } from 'vitest';
import { resolveRoomSwitch } from './room-switch';

describe('resolveRoomSwitch (단일 LiveKit 컨텍스트 정책)', () => {
  it('다른 컨텍스트 모두 비활성 → 충돌 없음(바로 입장)', () => {
    expect(resolveRoomSwitch('voice', { lecture: false, voice: false })).toBeNull();
    expect(resolveRoomSwitch('lecture', { lecture: false, voice: false })).toBeNull();
  });

  it('화상 채널 입장 시 강의가 활성 → 강의 충돌 + 확인 메시지', () => {
    const r = resolveRoomSwitch('voice', { lecture: true, voice: false });
    expect(r?.conflict).toBe('lecture');
    expect(r?.message).toContain('강의');
  });

  it('강의 입장 시 화상 채널이 활성 → 화상 채널 충돌 + 확인 메시지', () => {
    const r = resolveRoomSwitch('lecture', { lecture: false, voice: true });
    expect(r?.conflict).toBe('voice');
    expect(r?.message).toContain('화상');
  });

  it('같은 컨텍스트가 이미 활성이어도 다른 컨텍스트 비활성이면 충돌 없음', () => {
    // 화상 채널 활성 중 화상 채널(다른 방) 입장 — voice끼리 전환은 useVoiceChannel 내부 처리, 여기선 충돌 아님
    expect(resolveRoomSwitch('voice', { lecture: false, voice: true })).toBeNull();
    // 강의 활성 중 강의 모드 전환(publisher/viewer) — voice 없으면 충돌 아님
    expect(resolveRoomSwitch('lecture', { lecture: true, voice: false })).toBeNull();
  });
});
