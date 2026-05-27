import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { computeUnreadJump, type UnreadItemRect } from './unread-jump';

interface Measured {
  aboveIndex: number | null;
  belowIndex: number | null;
  els: HTMLElement[];
}

/**
 * scrollRef 컨테이너 안의 `[data-unread-jump]` 요소가 뷰포트 위/아래로 벗어났는지 측정.
 * scroll·resize·DOM 변화(MutationObserver) 시 rAF 디바운스로 재계산.
 */
export function useUnreadJump(scrollRef: RefObject<HTMLElement | null>): {
  hasAbove: boolean;
  hasBelow: boolean;
  jumpUp: () => void;
  jumpDown: () => void;
} {
  const [hasAbove, setHasAbove] = useState(false);
  const [hasBelow, setHasBelow] = useState(false);

  const measure = useCallback((): Measured => {
    const c = scrollRef.current;
    if (!c) return { aboveIndex: null, belowIndex: null, els: [] };
    const els = Array.from(c.querySelectorAll<HTMLElement>('[data-unread-jump]'));
    const cRect = c.getBoundingClientRect();
    const items: UnreadItemRect[] = els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top - cRect.top, bottom: r.bottom - cRect.top };
    });
    const { aboveIndex, belowIndex } = computeUnreadJump(items, { height: cRect.height });
    return { aboveIndex, belowIndex, els };
  }, [scrollRef]);

  const rafRef = useRef(0);
  useEffect(() => {
    const c = scrollRef.current;
    if (!c) return;
    const update = () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const { aboveIndex, belowIndex } = measure();
        setHasAbove(aboveIndex !== null);
        setHasBelow(belowIndex !== null);
      });
    };
    update();
    c.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const mo = new MutationObserver(update);
    mo.observe(c, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-unread-jump'] });
    return () => {
      cancelAnimationFrame(rafRef.current);
      c.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      mo.disconnect();
    };
  }, [measure, scrollRef]);

  const jumpUp = useCallback(() => {
    const { aboveIndex, els } = measure();
    if (aboveIndex !== null) els[aboveIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [measure]);

  const jumpDown = useCallback(() => {
    const { belowIndex, els } = measure();
    if (belowIndex !== null) els[belowIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [measure]);

  return { hasAbove, hasBelow, jumpUp, jumpDown };
}
