'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTracks, useLocalParticipant } from '@livekit/components-react';
import { Track, ParticipantEvent } from 'livekit-client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, PhoneOff, Maximize2 } from 'lucide-react';
import { isDocumentPiPSupported, requestPiPWindow } from '../lib/document-pip';
import { useCameraStore } from '@/features/camera/store';

/**
 * Document PiP (TASK-6190) — LiveKitRoom 내부에 마운트.
 *
 * - 탭 전환 시 브라우저가 mediaSession 'enterpictureinpicture'를 자동 호출 → OS 레벨 PiP 자동 노출(구글밋 방식).
 * - PiP 창엔 활성 화자/화면공유 1개 + 마이크·카메라·나가기·복귀 컨트롤(React portal + 스타일 복제).
 * - Chrome/Edge 116+ 만 동작. 미지원(Safari/FF/모바일)은 no-op → 기존 인앱 PiP 폴백.
 */
export function VideoDocPiP({ onLeave }: { onLeave: () => void }) {
  const [pipWin, setPipWin] = useState<Window | null>(null);

  const enter = useCallback(async () => {
    if (!isDocumentPiPSupported() || pipWin) return;
    const win = await requestPiPWindow();
    if (!win) return;
    win.addEventListener('pagehide', () => setPipWin(null), { once: true });
    setPipWin(win);
  }, [pipWin]);

  // 자동 진입 핸들러는 발화 시점 기준이라 최신 enter를 ref로 참조.
  const enterRef = useRef(enter);
  enterRef.current = enter;

  useEffect(() => {
    if (!isDocumentPiPSupported() || typeof navigator === 'undefined' || !navigator.mediaSession) return;
    // 'enterpictureinpicture'는 표준 MediaSessionAction이나 TS lib 타입에 없어 캐스팅.
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession) as (
      action: string,
      handler: (() => void) | null,
    ) => void;
    set('enterpictureinpicture', () => void enterRef.current());
    return () => { try { set('enterpictureinpicture', null); } catch { /* noop */ } };
  }, []);

  // 룸 떠날 때(언마운트)·창 변경 시 PiP 닫기.
  useEffect(() => {
    return () => { if (pipWin && !pipWin.closed) pipWin.close(); };
  }, [pipWin]);

  if (!pipWin) return null;

  const closeAnd = (after?: () => void) => {
    if (!pipWin.closed) pipWin.close();
    setPipWin(null);
    after?.();
  };

  return createPortal(
    <DocPiPBody
      onReturn={() => closeAnd(() => { try { window.focus(); } catch { /* noop */ } })}
      onLeave={() => closeAnd(onLeave)}
    />,
    pipWin.document.body,
  );
}

const PIP_EVENTS: ParticipantEvent[] = [
  ParticipantEvent.TrackMuted,
  ParticipantEvent.TrackUnmuted,
  ParticipantEvent.LocalTrackPublished,
  ParticipantEvent.LocalTrackUnpublished,
];

function DocPiPBody({ onReturn, onLeave }: { onReturn: () => void; onLeave: () => void }) {
  const tracks = useTracks(
    [
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Camera, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  // 본인 마이크/카메라 상태 — useLocalParticipant는 mute 변화에 re-render 안 하므로 직접 구독.
  const { localParticipant } = useLocalParticipant();
  const [, bump] = useState(0);
  useEffect(() => {
    const onChange = () => bump((t) => t + 1);
    // 메서드를 변수로 추출하면 `this`가 유실돼 eventemitter3가 this._events에서 터진다.
    // 반드시 멤버 호출 형태(localParticipant.on(...))로 호출해 this를 보존한다.
    const p = localParticipant as unknown as {
      on: (e: ParticipantEvent, fn: () => void) => void;
      off: (e: ParticipantEvent, fn: () => void) => void;
    };
    for (const e of PIP_EVENTS) p.on(e, onChange);
    return () => { for (const e of PIP_EVENTS) p.off(e, onChange); };
  }, [localParticipant]);
  const micOn = localParticipant.isMicrophoneEnabled;
  const camOn = localParticipant.isCameraEnabled;

  // 표시 트랙: 화면공유 → 본인 카메라(켜져 있을 때만). 강의·화상 인앱 PiP와 동일하게 원격 참가자 얼굴은
  // 표시하지 않는다(타인 입장+공유 없음 시 타인 얼굴 방지). 카메라 OFF면 트랙이 mute 상태로 남아
  // 검은 프레임이 뜨므로, 카메라가 켜져 있을 때만 본인 카메라를 잡고 OFF면 빈 상태('영상 없음')를 보인다.
  const focused =
    tracks.find((t) => t.source === Track.Source.ScreenShare) ??
    (camOn ? tracks.find((t) => t.source === Track.Source.Camera && t.participant.isLocal) : undefined);
  const focusedTrack = focused?.publication?.track ?? null;
  const isLocalCamera = focused?.source === Track.Source.Camera && !!focused?.participant.isLocal;
  const label = focused ? (focused.participant.name || focused.participant.identity || '캠프파이어') : '캠프파이어';

  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !focusedTrack) return;
    focusedTrack.attach(el);
    return () => { try { focusedTrack.detach(el); } catch { /* noop */ } };
  }, [focusedTrack]);

  return (
    <div className="relative flex h-screen w-screen flex-col bg-zinc-900 text-white">
      <div className="relative min-h-0 flex-1 bg-black">
        {focusedTrack ? (
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full object-contain ${isLocalCamera ? '-scale-x-100' : ''}`}
          />
        ) : (
          <div className="flex h-full items-center justify-center text-xs text-zinc-400">영상 없음</div>
        )}
        <div className="pointer-events-none absolute left-2 top-2 rounded bg-black/55 px-1.5 py-0.5 text-[11px]">{label}</div>
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 bg-zinc-900 p-2">
        <button
          type="button"
          onClick={() => void localParticipant.setMicrophoneEnabled(!micOn)}
          title={micOn ? '마이크 끄기' : '마이크 켜기'}
          aria-label={micOn ? '마이크 끄기' : '마이크 켜기'}
          className={`flex h-9 w-9 items-center justify-center rounded-full ${micOn ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-red-600 hover:bg-red-500'}`}
        >
          {micOn ? <Mic size={16} /> : <MicOff size={16} />}
        </button>
        <button
          type="button"
          onClick={() => {
            const next = !camOn;
            // 룸 카메라 의도 동기화 — 안 하면 rejoin 마커가 stale 저장돼 새로고침 시 카메라 상태 오복원.
            // VideoDocPiP는 강의·화상(privacy-off 룸)에만 마운트되므로 roomCameraOn으로 통일.
            useCameraStore.getState().setRoomCameraOn(next);
            void localParticipant.setCameraEnabled(next);
          }}
          title={camOn ? '카메라 끄기' : '카메라 켜기'}
          aria-label={camOn ? '카메라 끄기' : '카메라 켜기'}
          className={`flex h-9 w-9 items-center justify-center rounded-full ${camOn ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-zinc-600 hover:bg-zinc-500'}`}
        >
          {camOn ? <VideoIcon size={16} /> : <VideoOff size={16} />}
        </button>
        <button
          type="button"
          onClick={onLeave}
          title="나가기"
          aria-label="나가기"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 hover:bg-red-500"
        >
          <PhoneOff size={16} />
        </button>
        <button
          type="button"
          onClick={onReturn}
          className="flex h-9 items-center gap-1.5 rounded-full bg-zinc-700 px-3 text-xs font-medium hover:bg-zinc-600"
        >
          <Maximize2 size={14} /> 돌아가기
        </button>
      </div>
    </div>
  );
}
