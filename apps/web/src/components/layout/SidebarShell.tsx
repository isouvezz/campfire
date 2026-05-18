import type { ReactNode } from 'react';

interface SidebarShellProps {
  /** 상단(고정): 클래스 드롭다운 등 */
  top: ReactNode;
  /** 중앙(스크롤): 탭별 LNB */
  children: ReactNode;
  /** 하단(고정): 본인 프로필 */
  bottom: ReactNode;
  /** 모바일 sidebar 열림 여부 (off-canvas) */
  isOpen?: boolean;
  /** 모바일에서 닫기 */
  onClose?: () => void;
}

export function SidebarShell({ top, children, bottom, isOpen = true, onClose }: SidebarShellProps) {
  return (
    <>
      {onClose && isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}
      <aside
        className={
          `flex h-full w-60 shrink-0 flex-col border-r border-[#202225] bg-[#202225] ` +
          `md:relative md:translate-x-0 ` +
          (isOpen ? 'fixed inset-y-0 left-0 z-40 translate-x-0' : 'fixed inset-y-0 left-0 z-40 -translate-x-full md:translate-x-0') +
          ' transition-transform'
        }
        aria-label="사이드바"
      >
        <div className="shrink-0">{top}</div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="shrink-0 border-t border-[#2c2e35]">{bottom}</div>
      </aside>
    </>
  );
}
