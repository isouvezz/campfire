'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Maximize2, Minimize2 } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useCameraStore } from '../store';
import { getCameraPipMinimized, getCameraPipPosition, saveCameraPipPosition, setCameraPipMinimized } from '../lib/pip-position';
import { clampPipPosition, getPipDefaultPosition } from '@/features/video/components/_lib';
import { useFaceOverlay } from '../hooks/useFaceOverlay';
import { useReportFacePresence } from '../hooks/useReportFacePresence';
import { FaceOverlay } from './FaceOverlay';
import { getMediaSettings } from '@/lib/media-settings';
import { PipDeviceMenu } from './PipDeviceMenu';

// 강의 PiPView (VideoRoom.tsx)와 동일 — width만 고정, height는 비디오 영역 + 컨트롤바 stack에 따라 자동.
// 비디오 영역은 Tailwind `h-28 sm:h-48` (112/192), 컨트롤바는 `px-3 py-2` 자동 높이.
const WIDTH_DESKTOP = 320;
const WIDTH_MOBILE = 192;
const MARGIN = 16;
const DRAG_THRESHOLD = 4;

function getWidth() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return WIDTH_DESKTOP;
  return window.matchMedia('(min-width: 640px)').matches ? WIDTH_DESKTOP : WIDTH_MOBILE;
}

/**
 * 채팅 탭에서만 노출되는 본인 카메라 PiP. 강의 PiPView와 디자인 통일.
 * - 카메라 ON: 본인 영상
 * - 카메라 OFF: 회색 원 + 이름 이니셜 placeholder (강의 PiP와 동일 패턴)
 * - 하단 컨트롤바: 카메라 토글 1개 (강의 패턴 미러)
 * - isInRoom 시 숨김 (강의 LiveKit publisher가 카메라 점유, 별도 PIP 노출)
 */
export function CameraPiP() {
  const { data: session } = useSession();
  const localStream = useCameraStore((s) => s.localStream);
  const isInRoom = useCameraStore((s) => s.isInRoom);
  const userEnabled = useCameraStore((s) => s.userEnabled);
  const localEnabled = useCameraStore((s) => s.localEnabled);
  const setUserEnabled = useCameraStore((s) => s.setUserEnabled);
  const monitoringEnabled = useCameraStore((s) => s.monitoringEnabled);

  // 표시 조건 — hook보다 먼저 계산해 useLayoutEffect(pos 계산) deps에 사용한다.
  // monitoringEnabled가 클래스 로드 후 뒤늦게 true가 되면 컨테이너가 나중에 렌더되는데,
  // pos useLayoutEffect가 []이면 그땐 재실행되지 않아 pos가 null로 고착(좌상단 opacity 0 클릭 차단)된다.
  const shouldRender = !isInRoom && (monitoringEnabled || (userEnabled && localEnabled));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const thumbVideoRef = useRef<HTMLVideoElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [width, setWidth] = useState(getWidth);
  const [isDragging, setIsDragging] = useState(false);
  const [minimized, setMinimized] = useState(false); // mount 후 localStorage에서 load
  const [isMobile, setIsMobile] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const [overlayEnabled] = useState(() => getMediaSettings().faceOverlayEnabled !== false);
  const [camVideoEl, setCamVideoEl] = useState<HTMLVideoElement | null>(null);
  useEffect(() => { setCamVideoEl(videoRef.current); });
  const faceState = useFaceOverlay(camVideoEl, overlayEnabled);
  useReportFacePresence(faceState.status);

  // mount 시 minimized preference 로드
  useEffect(() => {
    setMinimized(getCameraPipMinimized());
  }, []);

  function toggleMinimized() {
    setMinimized((prev) => {
      const next = !prev;
      setCameraPipMinimized(next);
      return next;
    });
  }

  // viewport break point 반응형 — 컨테이너 width 갱신
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const update = () => setWidth(getWidth());
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 모바일(md 미만) 여부 — 최소화 시 상단 고정 동작에 사용
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 창 리사이즈 시 viewport 밖 보정 — element 실제 높이 측정 (강의 PIP 패턴)
  useEffect(() => {
    function onResize() {
      const el = containerRef.current;
      if (!el) return;
      setPos((prev) => {
        if (!prev) return prev;
        return clampPipPosition(prev, el.offsetWidth, el.offsetHeight, { width: window.innerWidth, height: window.innerHeight });
      });
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (localStream) {
      if (videoRef.current) videoRef.current.srcObject = localStream;
      if (thumbVideoRef.current) thumbVideoRef.current.srcObject = localStream;
    }
    // isMobile 포함: 최소화 상태에서 브레이크포인트(767px)를 넘으면 dockTop이 div↔button
    // 루트를 교체해 새 <video>가 마운트되므로, 새 엘리먼트에 stream을 재바인딩해야 검은 화면 방지.
  }, [localStream, minimized, isMobile]);

  // useLayoutEffect: layout이 확정된 뒤 offsetWidth/Height를 읽어야 0이 아닌 실측값 사용 가능.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const saved = getCameraPipPosition();
    if (saved) {
      setPos(clampPipPosition(saved, w, h, viewport, MARGIN));
    } else {
      setPos(getPipDefaultPosition(w, h, viewport, MARGIN));
    }
    // minimized·isMobile 포함: 접힘(dockTop)일 땐 containerRef가 없어 위가 early-return 되고,
    // 펼침으로 전환되면 새로 마운트된 컨테이너로 pos를 재계산해야 한다. shouldRender만 보면
    // 접힌 채 처음 표시된 뒤(pos=null) 펼칠 때 effect가 안 돌아 opacity:0·pointer-events:none로 안 보인다(#214 회귀).
  }, [shouldRender, minimized, isMobile]);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pos) return;
    // 버튼(또는 그 자식 icon)을 누른 경우엔 드래그 시작 X — 버튼 click 살림
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!ds.moved) {
      ds.moved = true;
      setIsDragging(true);
    }
    const el = containerRef.current;
    if (!el) return;
    const next = { x: ds.originX + dx, y: ds.originY + dy };
    setPos(clampPipPosition(next, el.offsetWidth, el.offsetHeight, { width: window.innerWidth, height: window.innerHeight }));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (ds?.moved) {
      setIsDragging(false);
      if (pos) saveCameraPipPosition(pos);
    }
  }

  // isInRoom(강의 PiP 별도 노출) / 모니터링 OFF & 수동 미사용이면 숨김 — shouldRender로 통합(위 정의).
  if (!shouldRender) return null;

  // 모바일에서 최소화하면 상단(헤더 위치쯤)에 고정 — 드래그 비활성, 최대화 시 원래 위치 복귀.
  const dockTop = minimized && isMobile;
  const isCamOff = !userEnabled || !localEnabled;
  const userName = session?.user?.name ?? '';
  const initial = userName.charAt(0) || '?';

  // 모바일 접힘: 컨트롤 없는 얼굴 전용 16:9 버블(우측상단). 탭하면 펼쳐진 PiP로 복원.
  if (dockTop) {
    return (
      <button
        type="button"
        onClick={toggleMinimized}
        aria-label="카메라 펼치기"
        style={{ position: 'fixed' }}
        className="z-[45] right-3 top-[calc(env(safe-area-inset-top,0px)+3.5rem)] overflow-hidden rounded-xl border border-control bg-popover shadow-2xl"
      >
        <div className="relative h-[54px] w-24">
          {!isCamOff && localStream ? (
            <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover -scale-x-100" />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-zinc-800 text-sm font-bold text-zinc-300">{initial}</div>
          )}
          {monitoringEnabled && !isCamOff && (
            <span className="pointer-events-none absolute right-1 top-1 flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75 [animation-duration:1.5s]" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
            </span>
          )}
        </div>
      </button>
    );
  }

  return (
    <div
      ref={containerRef}
      style={{
        position: 'fixed',
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        width,
        opacity: pos === null ? 0 : 1,
        pointerEvents: pos === null ? 'none' : undefined,
      }}
      className={`z-[45] select-none overflow-hidden rounded-lg border border-border dark:border-control bg-popover shadow-2xl ${
        isDragging ? 'shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40' : ''
      }`}
    >
      {/* 비디오 영역 = 드래그 핸들 (강의 PIP와 동일 h-28 sm:h-48). minimized 시 hidden. */}
      <div
        role="button"
        aria-label="카메라 PiP 드래그 핸들"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ touchAction: 'none' }}
        className={`relative h-28 overflow-hidden bg-zinc-800 sm:h-48 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'} ${minimized ? 'hidden' : ''}`}
      >
        {!isCamOff && localStream ? (
          <>
            {/* 본인 카메라는 셀카처럼 좌우반전(미러) — prejoin·강의 본인 타일과 동일. 표시용일 뿐 송출 영상엔 영향 없음. */}
            <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover -scale-x-100" />
            <FaceOverlay state={faceState} mirrored />
            {/* 녹화(캡쳐 모니터링) 중 표시 — 우상단 빨간 핑만(좌상단 상태 점과 높이 정렬). */}
            {monitoringEnabled && (
              <span className="pointer-events-none absolute right-2.5 top-2.5 m-1 flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75 [animation-duration:1.5s]" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
              </span>
            )}
          </>
        ) : (
          <div className="flex h-full items-center justify-center text-zinc-500">
            <div className="text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 text-2xl font-bold text-zinc-300">
                {initial}
              </div>
              <div className="mt-2 text-xs">카메라 꺼짐</div>
            </div>
          </div>
        )}
      </div>

      {/* 하단 컨트롤바 — minimized면 controlbar 전체가 드래그 핸들. 버튼은 onPointerDown에서 closest('button') check로 click 살림. */}
      <div
        className={`flex items-center justify-between px-3 py-2 ${minimized ? (isDragging ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
        onPointerDown={minimized ? onPointerDown : undefined}
        onPointerMove={minimized ? onPointerMove : undefined}
        onPointerUp={minimized ? onPointerUp : undefined}
        onPointerCancel={minimized ? onPointerUp : undefined}
        style={minimized ? { touchAction: 'none' } : undefined}
      >
        <div className="flex items-center gap-2">
          {minimized && (
            <div className="h-6 w-10 shrink-0 overflow-hidden rounded bg-zinc-800">
              {!isCamOff && localStream ? (
                <video ref={thumbVideoRef} autoPlay muted playsInline className="h-full w-full object-cover -scale-x-100" />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <CameraOff size={10} className="text-zinc-500" />
                </div>
              )}
            </div>
          )}
          {/* 최소화 시엔 썸네일이 '내 카메라'를 나타내므로 좁은 모바일 폭에선 라벨 숨김(컨트롤바 넘침 방지). 데스크톱·확장 시엔 유지. */}
          <div className={`min-w-0 truncate text-xs text-muted-foreground ${minimized ? 'hidden sm:block' : 'whitespace-nowrap'}`}>내 카메라</div>
        </div>
        <div className="flex gap-1">
          <PipDeviceMenu />
          <button
            onClick={toggleMinimized}
            className="flex items-center justify-center rounded p-1.5 bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground"
            title={minimized ? '카메라 영역 복원' : '카메라 영역 최소화'}
            aria-label={minimized ? '카메라 영역 복원' : '카메라 영역 최소화'}
          >
            {minimized ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
          </button>
          <button
            onClick={() => setUserEnabled(!userEnabled)}
            className={`flex items-center justify-center rounded p-1.5 ${
              isCamOff
                ? 'bg-control text-muted-foreground'
                : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'
            }`}
            title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
            aria-label={isCamOff ? '카메라 켜기' : '카메라 끄기'}
          >
            {isCamOff ? <CameraOff size={14} /> : <Camera size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
}
