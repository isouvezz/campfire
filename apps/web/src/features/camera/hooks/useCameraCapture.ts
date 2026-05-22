'use client';

import { useEffect, useRef } from 'react';
import { io, type Socket } from 'socket.io-client';
import { useCameraStore } from '../store';
import { env } from '@/lib/env';
import { COOKIE_NAME } from '@/lib/last-active-class';

/**
 * 카메라 자동 캡쳐 trigger 수신 hook. 최상위 layout에 1회 마운트.
 *
 * 서버가 매 10분(KST 08:00-19:50) 'camera:capture-request' broadcast →
 * 본 hook이 captureStream을 canvas로 잡아 jpeg blob 생성 후 POST.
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

async function captureStreamToBlob(stream: MediaStream): Promise<Blob | null> {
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
    const timer = setTimeout(() => reject(new Error('video load timeout')), 3000);
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      void video.play().then(() => resolve()).catch(() => resolve());
    };
  });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, height);

  // resource cleanup
  video.srcObject = null;

  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', JPEG_QUALITY);
  });
}

export function useCameraCapture(): void {
  const socketRef = useRef<Socket | null>(null);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const userEnabledRef = useRef<boolean>(true);
  const isInRoomRef = useRef<boolean>(false);

  const captureStream = useCameraStore((s) => s.captureStream);
  const userEnabled = useCameraStore((s) => s.userEnabled);
  const isInRoom = useCameraStore((s) => s.isInRoom);
  captureStreamRef.current = captureStream;
  userEnabledRef.current = userEnabled;
  isInRoomRef.current = isInRoom;

  useEffect(() => {
    let cancelled = false;
    fetch('/api/socket-token')
      .then((r) => r.ok ? r.json() as Promise<{ token: string }> : Promise.reject())
      .then(({ token }) => {
        if (cancelled) return;
        const s = io(API_URL, {
          auth: { token },
          reconnection: true,
          reconnectionAttempts: 10,
        });
        socketRef.current = s;
        s.on('camera:capture-request', async (payload: { jobId: string; timestamp: string }) => {
          const stream = captureStreamRef.current;
          const inRoom = isInRoomRef.current;
          const classId = readClassIdCookie();

          // 컨텍스트 인식 OFF 판정 (채팅·강의·음성 모두 커버):
          // - 룸 안(강의/음성/라운지): LiveKit 카메라 = captureStream. null이면 OFF.
          // - 룸 밖(채팅): userEnabled=false면 의도적 OFF. (userEnabled=true·stream=null은 권한/에러 → 미보고)
          const cameraOff = inRoom ? stream === null : !userEnabledRef.current;
          if (cameraOff) {
            if (classId) {
              try {
                await fetch('/api/v1/camera-captures/off-report', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ classId, jobId: payload.jobId }),
                });
              } catch { /* best-effort */ }
            }
            return;
          }
          if (!stream) return; // ON 판정인데 스트림 없음(채팅 권한/에러 edge) → 캡쳐·보고 X
          if (!classId) return; // class 미진입 → skip

          let blob: Blob | null = null;
          try {
            blob = await captureStreamToBlob(stream);
          } catch (err) {
            console.warn('[camera-capture] toBlob failed', err);
            return;
          }
          if (!blob) return;

          const fd = new FormData();
          fd.append('jobId', payload.jobId);
          fd.append('classId', classId);
          fd.append('image', blob, `${payload.jobId}.jpg`);
          try {
            await fetch('/api/v1/camera-captures', { method: 'POST', body: fd });
          } catch (err) {
            console.warn('[camera-capture] upload failed', err);
          }
        });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, []);
}
