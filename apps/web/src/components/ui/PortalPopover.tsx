'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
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
  placement = 'up',
  autoFocus = false,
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
  /** 펼침 방향: up=트리거 위(기본), down=트리거 아래, auto=공간에 맞춰 자동 */
  placement?: 'up' | 'down' | 'auto';
  /** 메뉴형 팝오버: 열릴 때 첫 항목으로 포커스 이동, 닫힐 때 트리거로 복원(키보드 접근성). */
  autoFocus?: boolean;
  panelClassName?: string;
  children: ReactNode;
}) {
  const [style, setStyle] = useState<CSSProperties>();
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const compute = () => {
      const r = anchorRef.current?.getBoundingClientRect();
      if (!r) return;
      // auto: 아래 공간이 부족하고 위가 더 넓으면 위로 펼친다(상단 행에서 잘림 방지).
      let openUp = placement === 'up';
      if (placement === 'auto') {
        const panelH = panelRef.current?.offsetHeight ?? 0;
        const spaceBelow = window.innerHeight - r.bottom;
        openUp = panelH > 0 && spaceBelow < panelH + gap && r.top > spaceBelow;
      }
      const vertical: CSSProperties = openUp
        ? { bottom: window.innerHeight - r.top + gap }
        : { top: r.bottom + gap };
      setStyle(
        align === 'center'
          ? { ...vertical, left: r.left + r.width / 2, transform: 'translateX(-50%)' }
          : { ...vertical, right: window.innerWidth - r.right },
      );
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, align, gap, placement, anchorRef]);

  // ESC로 닫기
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open, onClose]);

  // 메뉴형: 열릴 때 첫 포커스 가능한 항목으로 이동, 닫힐 때 트리거로 복원(키보드 사용자).
  useEffect(() => {
    if (!open || !autoFocus) return;
    const trigger = anchorRef.current;
    const first = panelRef.current?.querySelector<HTMLElement>(
      'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    first?.focus();
    return () => { trigger?.focus(); };
  }, [open, autoFocus, anchorRef]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div ref={panelRef} className={`fixed z-50 ${panelClassName}`} style={style}>
        {children}
      </div>
    </>,
    document.body,
  );
}
