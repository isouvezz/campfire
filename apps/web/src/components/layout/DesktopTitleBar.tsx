'use client';

import { useEffect, useState } from 'react';
import type { CSSProperties } from 'react';
import { hasCustomTitleBar } from '@/lib/desktop-bridge';

// 디스코드형 커스텀 타이틀바. Electron 셸(window.campfireDesktop)에서만 렌더된다.
// 네이티브 타이틀바·메뉴바는 window.ts(titleBarStyle: 'hidden')에서 숨기고,
// 이 스트립이 창 드래그 영역(-webkit-app-region: drag)을 제공한다.
// 창버튼(최소/최대/닫기)은 OS의 titleBarOverlay가 우상단에 그린다.
// 브라우저에선 isDesktop()=false → null 반환(완전 no-op).
const dragRegion = { WebkitAppRegion: 'drag' } as CSSProperties;

export function DesktopTitleBar() {
  const [desktop, setDesktop] = useState(false);

  useEffect(() => {
    if (!hasCustomTitleBar()) return;
    setDesktop(true);
    const root = document.documentElement;
    root.classList.add('is-desktop-shell');
    return () => root.classList.remove('is-desktop-shell');
  }, []);

  if (!desktop) return null;

  return (
    <div
      style={dragRegion}
      className="fixed inset-x-0 top-0 z-[100] flex h-[var(--titlebar-h)] select-none items-center justify-center bg-code-bg"
      aria-hidden
    >
      <span className="text-xs font-medium tracking-wide text-subtle-foreground">Campfire</span>
    </div>
  );
}
