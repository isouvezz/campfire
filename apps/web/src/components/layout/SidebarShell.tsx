import type { ReactNode } from 'react';
import { useFocusTrap } from '@/hooks/useFocusTrap';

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
  // 모바일에서 드로어가 열린 경우 Tab이 배경으로 빠져나가지 않도록 포커스 트랩 적용.
  // 데스크톱(isOpen=true, onClose=undefined)은 트랩 없이 일반 탭 동작 유지.
  const isMobileOpen = Boolean(onClose && isOpen);
  // active=isMobileOpen — 드로어가 열릴 때 트랩을 활성화, 닫힐 때 해제 (상시 마운트 aside 대응)
  const focusTrapRef = useFocusTrap<HTMLElement>(isMobileOpen);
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
        ref={focusTrapRef}
        className={
          `flex h-full w-60 shrink-0 flex-col border-r border-border-strong bg-background ` +
          `md:relative md:translate-x-0 ` +
          (isOpen ? 'fixed inset-y-0 left-0 z-40 translate-x-0' : 'fixed inset-y-0 left-0 z-40 -translate-x-full md:translate-x-0') +
          ' transition-transform'
        }
        aria-label="사이드바"
      >
        {/* 모바일 드로어는 fixed라 AppShell 컨테이너의 safe-area-top 패딩 밖 → 상단이 노치(Dynamic Island)에 겹침.
            드로어 상단에 직접 safe-area-top 적용(데스크톱은 md:pt-0로 무영향). */}
        <div className="shrink-0 pt-[env(safe-area-inset-top)] md:pt-0">{top}</div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        {/* 하단 프로필도 fixed 드로어라 홈 인디케이터에 겹침 → safe-area-bottom 적용(데스크톱 md:pb-0). */}
        <div className="shrink-0 border-t border-surface-panel pb-[env(safe-area-inset-bottom)] md:pb-0">{bottom}</div>
      </aside>
    </>
  );
}
