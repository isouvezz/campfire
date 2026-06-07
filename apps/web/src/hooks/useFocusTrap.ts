'use client';

import { useEffect, useRef } from 'react';

/**
 * 모달 focus trap. WCAG 2.4.3 (focus order) 준수.
 *
 * - active=true(기본)이고 컨테이너가 마운트될 때: 이전 focus 요소 저장 → 모달 내 첫 focusable로 자동 focus
 * - Tab/Shift+Tab keydown listener로 focus를 모달 내부로 가둠
 *   - Tab + last element → 첫 element로 wrap
 *   - Shift+Tab + first element → last element로 wrap
 * - active가 false→true로 바뀔 때 트랩을 재활성(상시 마운트 드로어에서 open 상태 전환 등)
 * - unmount 또는 active=false 전환 시: listener 제거 + 이전 focus 요소로 복원
 *
 * 사용:
 *   const ref = useFocusTrap<HTMLDivElement>();
 *   return <div ref={ref}>...</div>;
 *
 *   // 상시 마운트 드로어:
 *   const ref = useFocusTrap<HTMLElement>(isOpen);
 *
 * 주의:
 * - 모달 내 동적 콘텐츠 변경 시 first/last focusable은 keydown 시점에 재계산됨
 * - portal로 backdrop이 분리된 모달은 backdrop click이 trap 밖이지만, ESC/click-close는
 *   별도 hook(useEscClose, onClick={onClose})으로 처리되므로 정상 동작
 * - active를 생략하면 true로 기본 동작 — 기존 호출부 무변경 호환
 *
 * 중첩 모달 안전: 여러 트랩이 동시에 활성일 때 Tab은 **가장 나중에 마운트된(최상위)**
 * 트랩만 처리한다. (예전엔 각 트랩이 document에 리스너를 붙여, 바깥 트랩의 "focus 밖→끌어오기"가
 * 안쪽(portal) 모달 입력 중 Tab을 가로채려 마운트 순서에 의존하던 취약점.) 자동 focus·복원은
 * 각 인스턴스가 그대로 수행하고, Tab 가둠만 최상위로 한정한다. 단일 모달 동작은 불변.
 */
const focusTrapStack: symbol[] = [];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

export function useFocusTrap<T extends HTMLElement = HTMLElement>(active = true) {
  const containerRef = useRef<T | null>(null);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused = (typeof document !== 'undefined' ? document.activeElement : null) as HTMLElement | null;

    // 이 트랩을 스택 최상위로 등록 — Tab 가둠은 최상위 트랩만 수행(중첩 모달 안전).
    const trapToken = Symbol('focus-trap');
    focusTrapStack.push(trapToken);

    // 모달 내 첫 focusable로 자동 focus
    const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
    if (focusables.length > 0) {
      // requestAnimationFrame: 동적 콘텐츠 mount timing 보정 + 다른 useEffect의 focus 충돌 회피
      const raf = requestAnimationFrame(() => {
        focusables[0]?.focus();
      });
      // raf cleanup은 listener cleanup에서 함께 처리
      (container as unknown as { __focusTrapRaf?: number }).__focusTrapRaf = raf;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Tab') return;
      if (!container) return;
      // 최상위 트랩만 Tab을 가둔다 — 중첩 모달에서 바깥 트랩이 안쪽 모달 focus를 가로채지 않게.
      if (focusTrapStack[focusTrapStack.length - 1] !== trapToken) return;

      const nodes = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      if (nodes.length === 0) {
        e.preventDefault();
        return;
      }

      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (!first || !last) return;
      const active = document.activeElement as HTMLElement | null;

      // focus가 모달 밖에 있으면 첫 요소로 끌어옴
      if (!container.contains(active)) {
        e.preventDefault();
        first.focus();
        return;
      }

      if (e.shiftKey) {
        if (active === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const idx = focusTrapStack.lastIndexOf(trapToken);
      if (idx >= 0) focusTrapStack.splice(idx, 1);
      const raf = (container as unknown as { __focusTrapRaf?: number }).__focusTrapRaf;
      if (raf !== undefined) cancelAnimationFrame(raf);
      // 이전 focus 복원 (요소가 여전히 DOM에 있을 때만)
      if (previouslyFocused && typeof previouslyFocused.focus === 'function' && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [active]);

  return containerRef;
}
