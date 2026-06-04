'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useCameraStore } from '../store';
import { env } from '@/lib/env';
import { COOKIE_NAME } from '@/lib/last-active-class';
import { detectFace } from '../lib/face-detect';
import type { FaceResult } from '../lib/face-detect-lib';

/**
 * 카메라 자동 캡쳐 trigger 수신 hook. 최상위 layout에 1회 마운트.
 *
 * 서버가 매 10분(KST 06:00-23:50) 활성 클래스(activeClassIds)에 'camera:capture-request'
 * broadcast → 본 hook이 자기 클래스가 포함될 때 captureStream을 canvas로 잡아 jpeg blob 생성 후 POST.
 *
 * - captureStream: 채팅 모드는 localStream, 강의·라운지 모드는 RoomCameraSync가
 *   LiveKit local track으로 채워둠.
 * - 카메라 OFF / classId 없음 → skip.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
const API_URL =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.origin
    : env.api.publicUrl;

const JPEG_QUALITY = 0.9;

function readClassIdCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split(';').map((p) => p.trim());
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq) === COOKIE_NAME) {
      try { return decodeURIComponent(part.slice(eq + 1)) || null; } catch { return null; }
    }
  }
  return null;
}

async function captureStreamToBlob(stream: MediaStream): Promise<{ blob: Blob; face: FaceResult | null } | null> {
  const track = stream.getVideoTracks()[0];
  if (!track) return null;
  const settings = track.getSettings();
  const width = settings.width ?? 640;
  const height = settings.height ?? 480;

  // off-screen video element에 stream을 attach → 첫 frame 도착 후 캡쳐
  const video = document.createElement('video');
  video.srcObject = stream;
  video.muted = true;
  video.playsInline = true;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      // 타임아웃 시에도 stream 참조를 끊어 off-screen video 누수 방지(성공 경로의 cleanup은 미도달).
      video.pause();
      video.srcObject = null;
      reject(new Error('video load timeout'));
    }, 3000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      void video.play().then(() => resolve()).catch(() => resolve());
    };
  });

  // play() 직후엔 첫 frame이 아직 안 그려진 경우가 있어 검은 JPEG 발생.
  // requestVideoFrameCallback (Chrome 83+/Safari 15.4+) → 실제 frame 도착까지 대기.
  // 미지원 브라우저는 requestAnimationFrame → setTimeout 100ms 순서로 fallback.
  await new Promise<void>((resolve) => {
    if (typeof (video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => void }).requestVideoFrameCallback === 'function') {
      (video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => void }).requestVideoFrameCallback(resolve);
    } else {
      requestAnimationFrame(() => setTimeout(resolve, 100));
    }
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);

  let face: FaceResult | null = null;
  try { face = await detectFace(canvas, width, height); } catch { face = null; }

  // resource cleanup: pause 먼저 → play-abort 에러 억제 후 srcObject 해제
  video.pause();
  video.srcObject = null;

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', JPEG_QUALITY);
  });
  if (!blob) return null;
  return { blob, face };
}

export function useCameraCapture(): void {
  const socketRef = useRef<Socket | null>(null);
  const captureStreamRef = useRef<MediaStream | null>(null);

  const captureStream = useCameraStore((s) => s.captureStream);
  captureStreamRef.current = captureStream;

  useEffect(() => {
    // auth 콜백 형식: 초기 연결 및 매 재연결마다 호출되어 fresh 토큰을 발급받음.
    // 정적 객체 형식(`auth: { token }`)은 마운트 시 한 번만 토큰을 가져오므로
    // 재연결 시 만료된 토큰이 재사용되는 문제가 있음 (W3-R3).
    const s = io(API_URL, {
      auth: (cb: (data: { token: string }) => void) => {
        fetch('/api/socket-token')
          .then((r) => r.ok ? r.json() as Promise<{ token: string }> : Promise.reject())
          .then(({ token }) => cb({ token }))
          .catch(() => cb({ token: '' }));
      },
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = s;

    const STATUS_GRACE_MS = 6000;

    async function reportSkip(jobId: string, classId: string, reason: 'CAMERA_OFF' | 'CAPTURE_FAILED' | 'UPLOAD_FAILED') {
      try {
        await fetch('/api/v1/camera-captures/skip', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId, classId, reason }),
        });
      } catch { /* 보고 실패는 무시 — 캡쳐 본 흐름 방해 금지 */ }
    }

    async function capturedOnAnyDevice(jobId: string): Promise<boolean> {
      try {
        const r = await fetch(`/api/v1/camera-captures/status?jobId=${jobId}`);
        if (!r.ok) return false;
        return (await r.json() as { data: { captured: boolean } }).data.captured;
      } catch { return false; }
    }

    s.on('camera:capture-request', async (payload: { jobId: string; timestamp: string; activeClassIds?: string[] }) => {
      const classId = readClassIdCookie();
      if (!classId) return; // 클래스 미진입 → 모니터링 대상 아님

      // 서버가 스케줄·공휴일을 평가해 활성 클래스만 보낸다. 내 클래스가 빠졌으면 생략.
      // (구버전 payload엔 activeClassIds 없음 → 기존 동작 유지)
      if (Array.isArray(payload.activeClassIds) && !payload.activeClassIds.includes(classId)) return;

      // 클래스가 카메라 캡쳐를 비활성화했으면 캡쳐·난입 모달 모두 생략.
      if (!useCameraStore.getState().monitoringEnabled) return;

      // captureStream이 카메라 유무의 단일 기준 — 채팅은 localStream(userEnabled off면 null),
      // 룸은 LiveKit 트랙(RoomCameraSync). userEnabled(채팅 토글)는 룸 카메라와 무관하므로 보지 않는다.
      const stream = captureStreamRef.current;
      if (!stream) {
        // 카메라 OFF 알림 모달·스킵은 수강생(STUDENT)에게만. 강사·보조강사·매니저·멘토·ADMIN은 생략.
        if (!useCameraStore.getState().viewerIsStudent) return;
        // 카메라 OFF: 다른 기기(폰/태블릿)가 캡쳐 중일 수 있으니 유예 후 확인.
        await new Promise((r) => setTimeout(r, STATUS_GRACE_MS));
        if (await capturedOnAnyDevice(payload.jobId)) return; // 다른 기기가 처리 → 모달·스킵 없음
        useCameraStore.getState().setPendingCaptureModal({ jobId: payload.jobId, classId });
        return;
      }

      // 카메라 켜짐 — 다른 기기(폰/태블릿)의 오알림 방지를 위해 캡쳐/업로드 전에 즉시 "켜짐" 클레임.
      // OFF 기기는 캡쳐완료가 아니라 이 클레임을 보고 알림을 억제하므로, 업로드가 느리거나 실패해도
      // "하나라도 카메라 켜져있으면 알림 안 보냄"이 보장된다. best-effort(실패해도 캡쳐 흐름 무방해).
      void fetch('/api/v1/camera-captures/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: payload.jobId }),
      }).catch(() => {});

      let result: { blob: Blob; face: FaceResult | null } | null = null;
      try {
        result = await captureStreamToBlob(stream);
      } catch (err) {
        console.warn('[camera-capture] capture failed', err);
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }
      if (!result) {
        void reportSkip(payload.jobId, classId, 'CAPTURE_FAILED');
        return;
      }

      const fd = new FormData();
      fd.append('jobId', payload.jobId);
      fd.append('classId', classId);
      fd.append('image', result.blob, `${payload.jobId}.jpg`);
      if (result.face) {
        fd.append('faceConfidence', String(result.face.score));
        fd.append('faceBox', JSON.stringify(result.face.box));
      }
      try {
        const res = await fetch('/api/v1/camera-captures', { method: 'POST', body: fd });
        // 403은 클래스가 캡쳐를 비활성화한 정책 거부 — 업로드 실패 skip으로 기록하지 않는다.
        if (!res.ok && res.status !== 403) void reportSkip(payload.jobId, classId, 'UPLOAD_FAILED');
      } catch (err) {
        console.warn('[camera-capture] upload failed', err);
        void reportSkip(payload.jobId, classId, 'UPLOAD_FAILED');
      }
    });

    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);
}
