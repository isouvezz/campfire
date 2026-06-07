'use client';

import { useEffect, useRef } from 'react';
import { useCameraStore } from '@/features/camera/store';
import {
  saveRejoinMarker,
  readRejoinMarker,
  clearRejoinMarker,
  classIdFromRoomName,
} from '../lecture-rejoin';
import type { DisconnectReason } from './useLiveKit';

interface Params {
  /** livekit.connection (null이면 미연결) */
  connection: { roomName: string } | null;
  isConnecting: boolean;
  error: string | null;
  lastDisconnectReason: DisconnectReason | null;
  /** route에서 파생된 현재 클래스 id */
  selectedClassId: string | null;
  /** (classId) => connectLectureWithGuard(classId, 'auto') — 단일 LiveKit 컨텍스트 가드 경유 */
  connectLecture: (classId: string) => void;
}

/**
 * 강의 자동 재접속.
 *
 * 배포(Next buildId 스큐로 인한 하드 리로드)·새로고침으로 페이지가 리마운트되면
 * useLiveKit connection이 사라져 강의가 끊긴다. 탭별 sessionStorage 마커로
 * "직전에 강의에 있었다"를 기록해두고, 리마운트 후 1회 자동 재입장한다.
 *
 * 안전장치:
 * - 마커는 탭별(sessionStorage) — 멀티탭 중복입장/타 탭 eviction 회피.
 * - 재접속은 marker.classId === 현재 route classId일 때만 — 출석 캡쳐 오귀속 방지.
 * - 카메라 OFF 상태 보존 — 프라이버시(재접속이 카메라를 멋대로 켜지 않음).
 * - 명시 퇴장/강의종료('ended') 시 마커 삭제 — 의도치 않은 재입장 방지.
 * - 닫힌 강의 재접속은 토큰 403 → 마커 삭제, ranOnce로 루프 차단.
 * - connectLectureWithGuard 경유 — 음성 동시참여 단일컨텍스트 가드 유지.
 */
export function useLectureAutoRejoin({
  connection,
  isConnecting,
  error,
  lastDisconnectReason,
  selectedClassId,
  connectLecture,
}: Params): void {
  const connected = Boolean(connection);
  const roomName = connection?.roomName ?? null;

  // 1) 마커 유지: 강의 연결 동안 마커 저장 + 카메라 토글 시 갱신.
  useEffect(() => {
    if (!connected) return;
    const classId = classIdFromRoomName(roomName) ?? selectedClassId;
    if (!classId) return;
    saveRejoinMarker(classId, useCameraStore.getState().userEnabled);
    const unsub = useCameraStore.subscribe((state, prev) => {
      if (state.userEnabled !== prev.userEnabled) {
        saveRejoinMarker(classId, state.userEnabled);
      }
    });
    return () => unsub();
  }, [connected, roomName, selectedClassId]);

  // 2) 마커 삭제: 연결이 비정상이 아닌 사유로 끊기면(명시 퇴장 undefined / 강의종료 'ended') 삭제.
  //    'lost'(네트워크·서버)는 유지 → 리로드 시 재접속 허용.
  const prevConnectedRef = useRef(connected);
  useEffect(() => {
    const was = prevConnectedRef.current;
    prevConnectedRef.current = connected;
    if (was && !connected && lastDisconnectReason !== 'lost') {
      clearRejoinMarker();
    }
  }, [connected, lastDisconnectReason]);

  // 3) 마운트 1회 자동 재접속.
  const ranOnceRef = useRef(false);
  const rejoinPendingRef = useRef(false);
  useEffect(() => {
    if (ranOnceRef.current) return;
    if (connected) {
      ranOnceRef.current = true; // 이미 정상 연결됨 — 재접속 불필요
      return;
    }
    if (!selectedClassId) return; // route classId 아직 미확정 — 다음 렌더 대기(ranOnce 미설정)
    const marker = readRejoinMarker();
    if (!marker || marker.classId !== selectedClassId) {
      // 마커 없음 또는 다른 클래스(오귀속 방지) — 재접속 안 함
      ranOnceRef.current = true;
      return;
    }
    ranOnceRef.current = true;
    rejoinPendingRef.current = true;
    // 카메라 상태 복원(리로드로 userEnabled가 default true로 리셋됐을 수 있음) — connect 전에 적용.
    useCameraStore.getState().setUserEnabled(marker.cameraEnabled);
    connectLecture(marker.classId);
  }, [connected, selectedClassId, connectLecture]);

  // 4) 재접속 실패 정리: 시도가 끝났는데(연결 안 됨 + error) 닫힌 강의 등 → 마커 삭제(반복 시도 방지).
  useEffect(() => {
    if (!rejoinPendingRef.current || isConnecting) return;
    if (connected) {
      rejoinPendingRef.current = false; // 성공
    } else if (error) {
      rejoinPendingRef.current = false;
      clearRejoinMarker();
    }
  }, [isConnecting, connected, error]);
}
