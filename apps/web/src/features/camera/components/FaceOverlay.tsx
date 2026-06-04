'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { confidenceToPercent, projectBoxToCover } from '../lib/face-detect-lib';
import type { FaceOverlayState } from '../lib/face-detect-lib';

/**
 * 비디오 위 얼굴 상태 오버레이. 부모는 relative여야 함.
 * - variant 'full'(기본): 좌상단 "● 온라인 / ⚠ 자리 비움" 다크 필 + 감지 시 초록 박스 + 박스 좌상단 % 태그
 *   온라인=초록 펄스 점, 자리비움=경고 아이콘(녹화 중 빨간 핑과 색 중복 회피).
 * - variant 'dot': 좌상단 — 감지=초록 펄스 점 / 미감지=경고 아이콘(full 변형·CameraPiP과 동일), 박스·텍스트 없음 (그리드·조감·strip용)
 * - loading: 아무것도 안 그림
 * 우상단은 참가자 상태칩(마이크/카메라) 영역이라 좌상단에 배치.
 */
export function FaceOverlay({ state, variant = 'full', mirrored = false }: { state: FaceOverlayState; variant?: 'full' | 'dot'; mirrored?: boolean }) {
  // 오버레이 컨테이너(비디오와 같은 박스)의 종횡비 측정 — object-fit:cover 크롭 보정에 필요.
  const pillRef = useRef<HTMLDivElement>(null);
  const [containerAspect, setContainerAspect] = useState(0);
  useEffect(() => {
    const el = pillRef.current?.parentElement;
    if (!el) return;
    const update = () => setContainerAspect(el.clientHeight > 0 ? el.clientWidth / el.clientHeight : 0);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [state.status]);

  if (state.status === 'loading') return null;
  const face = state.status === 'detected' ? state.face : null;

  // variant 'dot'(그리드·조감·strip, 본인 타일): 감지 시 초록 펄스 점(기존 유지),
  // 미감지 시 빨간 핑 대신 경고 아이콘(full 변형·CameraPiP과 동일 — 녹화 중 빨간 핑과 색 중복 회피).
  if (variant === 'dot') {
    if (!face) {
      return (
        <span className="pointer-events-none absolute left-1 top-1">
          <AlertTriangle size={13} className="text-amber-400" aria-hidden />
        </span>
      );
    }
    return (
      <span className="pointer-events-none absolute left-1 top-1">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 [animation-duration:2s] bg-emerald-400" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
        </span>
      </span>
    );
  }

  return (
    <>
      <div ref={pillRef} className="pointer-events-none absolute left-1.5 top-1.5 flex items-center gap-1.5 rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-semibold text-white">
        {face ? (
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 [animation-duration:2s] bg-emerald-400" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
        ) : (
          <AlertTriangle size={13} className="text-amber-400" aria-hidden />
        )}
        {face ? '온라인' : '자리 비움'}
      </div>
      {face && (() => {
        // 얼굴 좌표는 "전체 프레임" 기준이지만 비디오는 object-fit:cover로 크롭돼 표시되므로
        // 프레임/컨테이너 종횡비 차이만큼 좌표를 보정한다(미러도 여기서 처리). Android 전면
        // 카메라 종횡비가 컨테이너와 크게 달라 박스가 어긋나던 문제의 핵심 보정.
        const frameAspect = face.frameW && face.frameH ? face.frameW / face.frameH : 0;
        const proj = projectBoxToCover(face.box, frameAspect, containerAspect, mirrored);
        // 박스를 컨테이너(0~1) 안으로 clamp. x·y·w·h를 각각 clamp하되 x+w·y+h 합이 1을 넘으면
        // 너비·높이를 잘라 가둔다(하단 컨트롤바 위로 넘침 방지).
        const bx = Math.min(Math.max(proj.x, 0), 1);
        const by = Math.min(Math.max(proj.y, 0), 1);
        const bw = Math.min(Math.max(proj.w, 0), 1 - bx);
        const bh = Math.min(Math.max(proj.h, 0), 1 - by);
        // 부동소수 잡음(예: 1-0.8=0.199999…) 제거 — 소수 2자리 %로 반올림.
        const pct = (n: number) => `${Math.round(n * 10000) / 100}%`;
        return (
          <div
            className="pointer-events-none absolute rounded-sm border-2 border-emerald-400/80"
            style={{
              left: pct(bx),
              top: pct(by),
              width: pct(bw),
              height: pct(bh),
            }}
          >
            <span className="absolute left-0 top-0 -translate-y-full rounded-t bg-emerald-500/90 px-1 text-[10px] font-medium leading-tight text-white">
              {confidenceToPercent(face.score)}%
            </span>
          </div>
        );
      })()}
    </>
  );
}
