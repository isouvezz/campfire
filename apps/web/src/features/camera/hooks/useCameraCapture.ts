'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useCameraStore } from '../store';
import { env } from '@/lib/env';
import { COOKIE_NAME } from '@/lib/last-active-class';
import { detectFace } from '../lib/face-detect';
import type { FaceResult } from '../lib/face-detect-lib';
import { jobIdToUtcDate, MONITOR_CLIP_DURATION_MS } from '@campfire/shared';
import { recordStreamToWebm } from '../lib/record-clip';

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

    // 캡쳐 귀속 클래스 — 룸(강의/화상) 진입 중이면 그 방의 실제 클래스(captureClassId), 아니면 쿠키/라우트.
    function resolveCaptureClassId(): string | null {
      return useCameraStore.getState().captureClassId ?? readClassIdCookie();
    }

    // 한 job 캡쳐 실행 — 소켓 트리거(reportOff=true: 카메라 OFF면 모달/스킵)와 재연결 catch-up
    // (reportOff=false: 카메라 미준비면 조용히 패스)에서 공유. captureStream이 카메라 유무의 단일 기준.
    async function runCaptureForJob(jobId: string, classId: string, reportOff: boolean) {
      if (!useCameraStore.getState().monitoringEnabled) return;

      const stream = captureStreamRef.current;
      if (!stream) {
        if (!reportOff) return; // catch-up: 권위 OFF 판정은 실제 트리거 시점에만 — 미준비면 조용히 패스
        if (!useCameraStore.getState().viewerIsStudent) return;
        await new Promise((r) => setTimeout(r, STATUS_GRACE_MS));
        if (await capturedOnAnyDevice(jobId)) return; // 다른 기기가 처리 → 모달·스킵 없음
        useCameraStore.getState().setPendingCaptureModal({ jobId, classId });
        return;
      }

      // 카메라 켜짐 — 멀티디바이스 오알림 방지를 위해 캡쳐/업로드 전에 즉시 "켜짐" 클레임(best-effort).
      void fetch('/api/v1/camera-captures/claim', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId }),
      }).catch(() => {});

      let result: { blob: Blob; face: FaceResult | null } | null = null;
      try {
        result = await captureStreamToBlob(stream);
      } catch (err) {
        console.warn('[camera-capture] capture failed', err);
        void reportSkip(jobId, classId, 'CAPTURE_FAILED');
        return;
      }
      if (!result) { void reportSkip(jobId, classId, 'CAPTURE_FAILED'); return; }

      const fd = new FormData();
      fd.append('jobId', jobId);
      fd.append('classId', classId);
      fd.append('image', result.blob, `${jobId}.jpg`);
      if (result.face) {
        fd.append('faceConfidence', String(result.face.score));
        fd.append('faceBox', JSON.stringify(result.face.box));
      }
      try {
        const res = await fetch('/api/v1/camera-captures', { method: 'POST', body: fd });
        // 403은 클래스가 캡쳐를 비활성화한 정책 거부 — 업로드 실패 skip으로 기록하지 않는다.
        if (!res.ok && res.status !== 403) void reportSkip(jobId, classId, 'UPLOAD_FAILED');
      } catch (err) {
        console.warn('[camera-capture] upload failed', err);
        void reportSkip(jobId, classId, 'UPLOAD_FAILED');
      }
    }

    s.on('camera:capture-request', async (payload: { jobId: string; timestamp: string; activeClassIds?: string[] }) => {
      const classId = resolveCaptureClassId();
      if (!classId) return; // 클래스 미진입 → 모니터링 대상 아님

      // stale 트리거 폐기 — 재연결 시 connectionStateRecovery가 옛 트리거를 재생할 수 있어,
      // job 시각이 현재로부터 11분 초과 과거 / 2분 초과 미래면 무시(늦은 캡쳐·엉뚱한 OFF 모달 방지).
      const jobDate = jobIdToUtcDate(payload.jobId);
      if (jobDate) {
        const ageMs = Date.now() - jobDate.getTime();
        if (ageMs > 11 * 60 * 1000 || ageMs < -2 * 60 * 1000) return;
      }

      // 서버가 스케줄·공휴일을 평가해 활성 클래스만 보낸다. 내 클래스가 빠졌으면 생략(구버전 payload는 통과).
      if (Array.isArray(payload.activeClassIds) && !payload.activeClassIds.includes(classId)) return;

      await runCaptureForJob(payload.jobId, classId, true);
    });

    // 매니저 온디맨드 모니터 클립 — 본인이 대상일 때만(룸 라우팅으로 본인 소켓만 수신).
    s.on('monitor:clip-request', async (payload: { requestId: string; classId: string; requestedAt?: number }) => {
      // 재연결 시 connectionStateRecovery가 옛 요청을 재생할 수 있어, 60초 초과 과거면 무시(뒤늦은 녹화 방지).
      if (typeof payload.requestedAt === 'number' && Date.now() - payload.requestedAt > 60_000) return;
      const stream = captureStreamRef.current;
      if (!stream) {
        // 카메라 OFF — 매니저에게 불가 통지
        try {
          await fetch(`/api/v1/monitor-clips/${payload.requestId}/unavailable`, { method: 'POST' });
        } catch { /* best-effort */ }
        return;
      }
      let result: { blob: Blob; durationMs: number; mimeType: string } | null = null;
      try { result = await recordStreamToWebm(stream, MONITOR_CLIP_DURATION_MS); } catch { result = null; }
      if (!result) {
        try { await fetch(`/api/v1/monitor-clips/${payload.requestId}/unavailable`, { method: 'POST' }); } catch { /* */ }
        return;
      }
      const fd = new FormData();
      fd.append('requestId', payload.requestId);
      fd.append('durationMs', String(result.durationMs));
      fd.append('mimeType', result.mimeType);
      fd.append('clip', result.blob, `${payload.requestId}.webm`);
      try {
        await fetch('/api/v1/monitor-clips', { method: 'POST', body: fd });
      } catch (err) {
        // 업로드 네트워크 실패 — 다른 실패 경로와 동일하게 불가 보고(매니저 통지 + 행 상태 정리).
        console.warn('[monitor-clip] upload failed', err);
        try { await fetch(`/api/v1/monitor-clips/${payload.requestId}/unavailable`, { method: 'POST' }); } catch { /* */ }
      }
    });

    // (재)연결 catch-up — api 재시작·일시 끊김으로 놓친 현재 슬롯 트리거를 보강(카메라 ON일 때만, OFF 보고 X).
    s.on('connect', () => {
      void (async () => {
        const classId = resolveCaptureClassId();
        if (!classId || !useCameraStore.getState().monitoringEnabled) return;
        try {
          const r = await fetch(`/api/v1/camera-captures/current?classId=${encodeURIComponent(classId)}`);
          if (!r.ok) return;
          const { data } = await r.json() as { data: { jobId: string; active: boolean } };
          if (!data.active) return;
          if (await capturedOnAnyDevice(data.jobId)) return; // 이미 이 슬롯 캡쳐됨
          await runCaptureForJob(data.jobId, classId, false);
        } catch { /* best-effort */ }
      })();
    });

    return () => {
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);
}
