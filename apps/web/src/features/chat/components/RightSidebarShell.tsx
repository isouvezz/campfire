'use client';

import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { FileDropHandlers } from '../hooks/useFileDropZone';

interface RightSidebarShellProps {
  /** 헤더 좌측 아이콘 (lucide-react size 14 권장) */
  icon?: ReactNode;
  /** 헤더 제목 */
  title: string;
  /** 제목 옆 숫자 배지 (멤버 수, 알림 수 등). undefined면 미표시 */
  count?: number | string;
  /** 헤더 우측 추가 액션 (X 닫기 버튼 좌측에 노출) */
  headerActions?: ReactNode;
  onClose: () => void;
  /** 본문 — overflow-y-auto된 영역 안에 들어감 */
  children: ReactNode;
  /** 패널 너비 — Tailwind 클래스 (기본 md:w-80). thread는 md:w-[380px], member는 md:w-60 */
  widthClassName?: string;
  /** 푸터 (입력창 등) — 본문 스크롤 영역 밖에 sticky로 위치 */
  footer?: ReactNode;
  /** aria-label for close button */
  closeLabel?: string;
  /** 패널 전체를 파일 드롭존으로 만들 때 — useFileDropZone().dropHandlers를 그대로 전달 */
  dropHandlers?: FileDropHandlers;
  /** 드롭 중 표시할 오버레이 (패널 루트에 absolute로 렌더) */
  dropOverlay?: ReactNode;
  /** true이면 헤더 행을 렌더하지 않음 (ActivityHub 등 외부에서 헤더를 직접 소유할 때) */
  hideHeader?: boolean;
  /**
   * true이면 모바일 backdrop·fixed 드로어 escalation을 끄고, 부모 pane을 그대로 채운다
   * (relative h-full w-full). ActivityHub처럼 외부가 이미 단일 컬럼 pane을 소유한 경우 사용.
   * 데스크톱 레이아웃은 embedded 여부와 무관하게 동일.
   */
  embedded?: boolean;
  /**
   * true이면 모바일에서 우측 90vw 드로어 대신 **풀스크린 + 우→좌 슬라이드 인**(네이티브 push식).
   * 데스크톱(md:)은 무관하게 기존 우측 패널 유지. (스레드 풀뷰용)
   */
  mobileFullScreen?: boolean;
  /**
   * 제공 시 **모바일에서만** 기본 헤더 대신 이 노드를 렌더(데스크톱은 기본 헤더 유지).
   * 채널 헤더식 chrome(뒤로·제목·액션)을 모바일 스레드에 쓰기 위함.
   */
  mobileHeader?: ReactNode;
}

/**
 * 우측 사이드바 4종(NotificationInbox / MemberPanel / PinPanel / ThreadPanel)이
 * 동일한 헤더·여백·배경을 갖도록 묶어주는 wrapper.
 *
 * 이전: 각 패널마다 헤더 padding(px-3 py-2.5 vs px-4 py-3), 너비(60/80/400),
 * 닫기 버튼 색상이 제각각이라 사용자가 패널 간 전환 시 시각적 jitter를 느꼈음.
 *
 * 통일 규칙:
 * - container: `bg-surface-panel` body, `border-l border-border-strong`, full height flex column
 * - header: `border-b border-border-strong bg-surface-panel/50 px-4 py-2`, icon(14) + title + count + close
 * - close 버튼: `rounded-lg p-1.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong`
 */
export function RightSidebarShell({
  icon,
  title,
  count,
  headerActions,
  onClose,
  children,
  widthClassName = 'md:w-80',
  footer,
  closeLabel,
  dropHandlers,
  dropOverlay,
  hideHeader = false,
  embedded = false,
  mobileFullScreen = false,
  mobileHeader,
}: RightSidebarShellProps) {
  // embedded: 부모 pane을 채우는 static 레이아웃(모바일에서도 fixed/backdrop/z escalation 없음).
  // mobileFullScreen: 모바일 풀스크린 + 우→좌 슬라이드(데스크톱은 우측 패널). 백드롭 불필요(전체 덮음).
  // non-embedded(기본): 모바일에서 우측 90vw fixed 드로어 + backdrop, 데스크톱에서 md:relative.
  const mobileLayout = embedded
    ? 'relative h-full w-full'
    // 데스크톱 폭은 widthClassName(예: 스레드 md:w-[420px])이 소유한다. 여기에 md:w-full을 두면
    // arbitrary 폭(w-[420px])이 Tailwind CSS에서 preset(w-full)보다 먼저 생성돼 md:w-full이 이겨버려
    // 스레드가 데스크톱에서 우측 패널이 아니라 풀폭으로 메인 채팅을 덮는 회귀가 났다(#371). md:w-full 제거.
    : mobileFullScreen
      ? 'fixed inset-0 z-[61] w-full animate-slide-in-right md:relative md:z-auto md:inset-auto md:animate-none'
      : 'fixed inset-y-0 right-0 z-[61] w-[90vw] max-w-sm md:relative md:w-full md:z-auto md:inset-auto';
  return (
    <>
      {/* 모바일 backdrop — md+/embedded/풀스크린에서는 미렌더(풀스크린은 화면 전체를 덮음). */}
      {!embedded && !mobileFullScreen && (
        <div className="md:hidden fixed inset-0 z-[60] bg-black/50" onClick={onClose} aria-hidden="true" />
      )}
      <div
        // footer(ChatInput 등)가 있으면 그 footer가 자체적으로 하단 safe-area를 처리하므로
        // 래퍼에 또 pb-safe-area를 주면 이중 적용돼 입력창이 뜬다 → footer 있을 땐 래퍼 하단 inset 생략.
        className={`flex flex-col border-l border-border-strong bg-surface-panel h-full ${mobileLayout} pt-[env(safe-area-inset-top)] md:pt-0 ${footer ? '' : 'pb-[env(safe-area-inset-bottom)] md:pb-0'} ${widthClassName}`}
        {...dropHandlers}
      >
        {dropOverlay}
        {/* 모바일 전용 커스텀 헤더(스레드 채널식). 제공 시 모바일에서만 노출, 데스크톱은 아래 기본 헤더. */}
        {!hideHeader && mobileHeader && <div className="md:hidden">{mobileHeader}</div>}
        {!hideHeader && (
          <div className={`${mobileHeader ? 'hidden md:flex' : 'flex'} h-12 items-center justify-between border-b border-border-strong bg-surface-panel/50 px-4 py-2`}>
            <div className="flex min-w-0 items-center gap-2">
              {icon && <span className="text-muted-foreground">{icon}</span>}
              <h3 className="truncate text-sm font-semibold text-foreground-strong">{title}</h3>
              {count !== undefined && (
                <span className="rounded-full bg-control/50 px-1.5 text-[10px] font-bold text-muted-foreground">{count}</span>
              )}
            </div>
            <div className="flex items-center gap-1">
              {headerActions}
              <button
                onClick={onClose}
                className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong"
                aria-label={closeLabel ?? '패널 닫기'}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto">{children}</div>
          {footer}
        </div>
      </div>
    </>
  );
}
