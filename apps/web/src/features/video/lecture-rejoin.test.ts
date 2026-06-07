// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveRejoinMarker,
  readRejoinMarker,
  clearRejoinMarker,
  classIdFromRoomName,
} from './lecture-rejoin';

const T0 = 1_000_000_000_000;

describe('lecture-rejoin marker', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it('저장 후 읽으면 동일 마커 반환', () => {
    saveRejoinMarker('cls-a', true, T0);
    expect(readRejoinMarker(T0 + 1000)).toEqual({ classId: 'cls-a', cameraEnabled: true, ts: T0 });
  });

  it('마커 없으면 null', () => {
    expect(readRejoinMarker(T0)).toBeNull();
  });

  it('카메라 OFF 상태가 보존된다 (프라이버시)', () => {
    saveRejoinMarker('cls-a', false, T0);
    expect(readRejoinMarker(T0 + 1000)?.cameraEnabled).toBe(false);
  });

  it('TTL(5분) 초과 마커는 무효 + 자동 삭제', () => {
    saveRejoinMarker('cls-a', true, T0);
    expect(readRejoinMarker(T0 + 5 * 60_000 + 1)).toBeNull();
    // 자동 삭제됐으므로 TTL 내 시각으로 다시 읽어도 없음
    expect(readRejoinMarker(T0 + 1000)).toBeNull();
  });

  it('TTL 경계 내(정확히 5분)는 유효', () => {
    saveRejoinMarker('cls-a', true, T0);
    expect(readRejoinMarker(T0 + 5 * 60_000)).not.toBeNull();
  });

  it('손상된 JSON은 null + 삭제', () => {
    window.sessionStorage.setItem('campfire:lecture-rejoin:v1', '{not json');
    expect(readRejoinMarker(T0)).toBeNull();
  });

  it('classId 누락된 마커는 무효', () => {
    window.sessionStorage.setItem('campfire:lecture-rejoin:v1', JSON.stringify({ cameraEnabled: true, ts: T0 }));
    expect(readRejoinMarker(T0)).toBeNull();
  });

  it('빈 classId는 저장하지 않는다', () => {
    saveRejoinMarker('', true, T0);
    expect(readRejoinMarker(T0)).toBeNull();
  });

  it('clear 후 읽으면 null', () => {
    saveRejoinMarker('cls-a', true, T0);
    clearRejoinMarker();
    expect(readRejoinMarker(T0)).toBeNull();
  });

  it('cameraEnabled가 비boolean이면 false로 폴백', () => {
    window.sessionStorage.setItem('campfire:lecture-rejoin:v1', JSON.stringify({ classId: 'cls-a', cameraEnabled: 'yes', ts: T0 }));
    expect(readRejoinMarker(T0)?.cameraEnabled).toBe(false);
  });
});

describe('classIdFromRoomName', () => {
  it('class- 접두사 추출', () => {
    expect(classIdFromRoomName('class-cls-backend-5')).toBe('cls-backend-5');
  });
  it('접두사 불일치면 null', () => {
    expect(classIdFromRoomName('room-x')).toBeNull();
  });
  it('null/빈값이면 null', () => {
    expect(classIdFromRoomName(null)).toBeNull();
    expect(classIdFromRoomName(undefined)).toBeNull();
    expect(classIdFromRoomName('')).toBeNull();
  });
});
