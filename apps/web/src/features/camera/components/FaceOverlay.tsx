'use client';

import { confidenceToPercent } from '../lib/face-detect-lib';
import type { FaceOverlayState } from '../lib/face-detect-lib';

/**
 * 비디오 위 얼굴 상태 오버레이. 부모는 relative여야 함.
 * - detected: 우상단 "● 온라인" 다크 필(초록 펄스 점) + 초록 박스 + 박스 좌상단 % 태그
 * - absent: 우상단 "● 자리 비움" 다크 필(빨강 펄스 점)
 * - loading: 아무것도 안 그림(검출 준비 전/미지원)
 */
export function FaceOverlay({ state }: { state: FaceOverlayState }) {
  if (state.status === 'loading') return null;
  const face = state.status === 'detected' ? state.face : null;
  const dotColor = face ? 'bg-emerald-400' : 'bg-red-500';
  return (
    <>
      {/* 우상단 상태 필: 다크 라운드 + 펄스 점 + 텍스트(감지=정상 / 미감지=자리 비움) */}
      <div className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-1.5 rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-semibold text-white">
        <span className="relative flex h-2 w-2">
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 [animation-duration:2s] ${dotColor}`} />
          <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColor}`} />
        </span>
        {face ? '온라인' : '자리 비움'}
      </div>

      {/* 감지 시 박스 + 좌상단 % 태그 */}
      {face && (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-emerald-400/80"
          style={{
            left: `${face.box.x * 100}%`,
            top: `${face.box.y * 100}%`,
            width: `${face.box.w * 100}%`,
            height: `${face.box.h * 100}%`,
          }}
        >
          <span className="absolute left-0 top-0 -translate-y-full rounded-t bg-emerald-500/90 px-1 text-[10px] font-medium leading-tight text-white">
            {confidenceToPercent(face.score)}%
          </span>
        </div>
      )}
    </>
  );
}
