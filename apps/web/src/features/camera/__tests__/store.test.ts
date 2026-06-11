import { describe, it, expect, beforeEach } from 'vitest';
import { useCameraStore } from '../store';

describe('useCameraStore', () => {
  beforeEach(() => {
    useCameraStore.setState({
      localStream: null,
      localEnabled: false,
      permissionState: 'unknown',
      isInRoom: false,
      userEnabled: true,
      roomCameraOn: false,
      monitoringEnabled: false,
    });
  });

  it('초기 상태: stream null, enabled false, permission unknown, room inactive', () => {
    const s = useCameraStore.getState();
    expect(s.localStream).toBeNull();
    expect(s.localEnabled).toBe(false);
    expect(s.permissionState).toBe('unknown');
    expect(s.isInRoom).toBe(false);
  });

  it('setIsInRoom: 룸 active flag 토글', () => {
    useCameraStore.getState().setIsInRoom(true);
    expect(useCameraStore.getState().isInRoom).toBe(true);
    useCameraStore.getState().setIsInRoom(false);
    expect(useCameraStore.getState().isInRoom).toBe(false);
  });

  it('setPermissionState: 권한 상태 갱신', () => {
    useCameraStore.getState().setPermissionState('granted');
    expect(useCameraStore.getState().permissionState).toBe('granted');
    useCameraStore.getState().setPermissionState('denied');
    expect(useCameraStore.getState().permissionState).toBe('denied');
  });

  it('setLocalStream: stream 갱신 시 localEnabled가 stream 유무에 연동', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.getState().setLocalStream(fakeStream);
    expect(useCameraStore.getState().localStream).toBe(fakeStream);
    expect(useCameraStore.getState().localEnabled).toBe(true);

    useCameraStore.getState().setLocalStream(null);
    expect(useCameraStore.getState().localStream).toBeNull();
    expect(useCameraStore.getState().localEnabled).toBe(false);
  });

  it('userEnabled default true (캠프파이어 기본 ON 정책)', () => {
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('setUserEnabled: 사용자 명시적 ON/OFF 토글', () => {
    useCameraStore.getState().setUserEnabled(false);
    expect(useCameraStore.getState().userEnabled).toBe(false);
    useCameraStore.getState().setUserEnabled(true);
    expect(useCameraStore.getState().userEnabled).toBe(true);
  });

  it('roomCameraOn default false (강의/화상 입장 시 프라이버시 우선 OFF)', () => {
    expect(useCameraStore.getState().roomCameraOn).toBe(false);
  });

  it('setRoomCameraOn: 룸 카메라 의도 ON/OFF 토글(userEnabled와 독립)', () => {
    useCameraStore.getState().setRoomCameraOn(true);
    expect(useCameraStore.getState().roomCameraOn).toBe(true);
    expect(useCameraStore.getState().userEnabled).toBe(true); // 채팅 의도는 무영향
    useCameraStore.getState().setRoomCameraOn(false);
    expect(useCameraStore.getState().roomCameraOn).toBe(false);
  });

  it('monitoringEnabled 기본 false(로딩 중엔 OFF), setMonitoringEnabled로 변경', () => {
    expect(useCameraStore.getState().monitoringEnabled).toBe(false);
    useCameraStore.getState().setMonitoringEnabled(true);
    expect(useCameraStore.getState().monitoringEnabled).toBe(true);
  });
});
