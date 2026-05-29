'use client';

import { useEffect, useLayoutEffect, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/**
 * 컨트롤바처럼 overflow가 걸린 컨테이너 안에서 트리거 위에 띄우는 드롭다운/팝오버.
 *
 * 컨트롤바가 overflow-x-auto이면 CSS 명세상 overflow-y도 auto로 계산되어
 * absolute 드롭다운이 세로로 잘려 화면 뒤로 숨는다. → body 포털 + fixed로 회피하고
 * 트리거의 getBoundingClientRect로 위치를 계산한다.
 */
export function PortalPopover({
  open,
  onClose,
  anchorRef,
  align = 'right',
  gap = 8,
  panelClassName = '',
  children,
}: {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  /** 트리거 기준 가로 정렬: right=우측 끝 맞춤, center=가운데 정렬 */
  align?: 'right' | 'center';
  /** 트리거와 패널 사이 간격(px) */
  gap?: number;
  panelClassName?: string;
  children: ReactNode;
}) {
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;
    const compute = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (!r) return;
      const bottom = window.innerHeight - r.top + gap;
      setStyle(
        align === 'center'
          ? { bottom, left: r.left + r.width / 2, transform: 'translateX(-50%)' }
          : { bottom, right: window.innerWidth - r.right },
      );
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, align, gap, anchorRef]);

  // ESC로 닫기
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className={`fixed z-50 ${panelClassName}`} style={style}>
        {children}
      </div>
    </>,
    document.body,
  );
}
