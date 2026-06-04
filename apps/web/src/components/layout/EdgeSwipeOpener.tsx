'use client';

import { useRef } from 'react';

const EDGE_WIDTH = 18; // 좌엣지 핫존 폭(px) — 좁게 둬서 콘텐츠 탭 방해 최소화
const OPEN_THRESHOLD = 48; // 이만큼 우측으로 끌면 드로어 오픈
const HORIZONTAL_BIAS = 1.2; // 가로 우세(dx > dy*bias)일 때만 — 세로 스크롤 오인 방지

/**
 * 좌측 엣지에서 우측으로 스와이프하면 사이드바 드로어를 연다(모바일 전용, md:hidden).
 * 햄버거(좌상단) 도달이 불편한 큰 폰에서 표준 네이티브 제스처 제공.
 *
 * 충돌 회피:
 * - 핫존을 화면 좌엣지 18px로 한정 → 메시지 우스와이프 답글(메시지 행에서 시작)과 시작점이 겹치지 않음.
 *   엣지에서 시작한 터치는 핫존이 캡처하므로 그 아래 콘텐츠/메시지로 전달되지 않음.
 * - touchAction: 'pan-y' → 핫존 위에서도 세로 스크롤은 그대로 동작, 가로만 가로챔.
 * - 드로어가 열려 있을 땐 렌더하지 않음(부모에서 게이팅) → 백드롭/닫기와 무간섭.
 */
export function EdgeSwipeOpener({ onOpen }: { onOpen: () => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  return (
    <div
      className="fixed inset-y-0 left-0 z-30 md:hidden"
      style={{ width: EDGE_WIDTH, touchAction: 'pan-y' }}
      aria-hidden
      onTouchStart={(e) => {
        const t = e.touches[0];
        if (!t) return;
        start.current = { x: t.clientX, y: t.clientY };
        fired.current = false;
      }}
      onTouchMove={(e) => {
        if (!start.current || fired.current) return;
        const t = e.touches[0];
        if (!t) return;
        const dx = t.clientX - start.current.x;
        const dy = Math.abs(t.clientY - start.current.y);
        if (dx > OPEN_THRESHOLD && dx > dy * HORIZONTAL_BIAS) {
          fired.current = true;
          start.current = null;
          onOpen();
        }
      }}
      onTouchEnd={() => { start.current = null; }}
      onTouchCancel={() => { start.current = null; }}
    />
  );
}
