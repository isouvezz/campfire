'use client';

import { createPortal } from 'react-dom';
import { Settings, Monitor } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { UserStatusPopup } from '@/components/ui/UserStatusPopup';
import { ProfileSettingsModal } from '@/components/ui/ProfileSettingsModal';
import { GetAppModal } from '@/components/ui/GetAppModal';
import { isDesktop } from '@/lib/desktop-bridge';
import { isNativeMobile } from '@/lib/mobile-bridge';
import { canEditClassSettings } from '@/components/ui/ClassSettingsModal/_lib';

interface ProfileFooterProps {
  selectedClassId: string | null;
  enrollmentRole: string | undefined;
  onOpenClassSettings: () => void;
  onReplayTutorial?: () => void;
}

export function ProfileFooter({
  selectedClassId,
  enrollmentRole,
  onOpenClassSettings,
  onReplayTutorial,
}: ProfileFooterProps) {
  const { data: session, status: sessionStatus } = useSession();
  const router = useRouter();
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState<string | null>(null);
  const userName = resolvedName ?? session?.user?.name ?? '';
  const userId = session?.user?.id ?? '';
  const isLoading = sessionStatus === 'loading' || (!resolvedName && !session?.user?.name);
  const [showPopup, setShowPopup] = useState(false);
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const [showGetApp, setShowGetApp] = useState(false);
  // "캠프파이어 앱 받기"는 웹 브라우저에서만 — 이미 데스크톱 셸/모바일 네이티브 안이면 받을 이유 없음.
  // window 의존이라 마운트 후 판정(SSR/hydration mismatch 방지).
  const [canGetApp, setCanGetApp] = useState(false);
  useEffect(() => { setCanGetApp(!isDesktop() && !isNativeMobile()); }, []);
  const [userStatus, setUserStatus] = useState('online');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusEmoji, setStatusEmoji] = useState<string | null>(null);

  // 초기 상태 + 이름 로드
  useEffect(() => {
    fetch('/api/v1/users/me')
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (json?.data) {
          setResolvedName(json.data.name ?? null);
          setResolvedAvatarUrl(json.data.avatarUrl ?? null);
          setUserStatus(json.data.status?.toLowerCase() ?? 'online');
          setStatusMessage(json.data.statusMessage ?? null);
          setStatusEmoji(json.data.statusEmoji ?? null);
        }
      })
      .catch(() => {});
  }, []);

  // user-status-change CustomEvent 구독 — auto-IDLE / 다른 컴포넌트의 status 변경을 본인 프로필 영역에 즉시 반영.
  // AppShell의 useAutoIdle이 5분 무활동 시 dispatch하는 이벤트를 잡아 본인 dot 색을 갱신한다.
  // 없으면 본인 화면에선 자기 IDLE 전환이 보이지 않음 (Phase 1 도입 후 발견된 버그).
  useEffect(() => {
    function handleStatusEvent(e: Event) {
      const detail = (e as CustomEvent).detail as { status?: string; statusMessage?: string | null; statusEmoji?: string | null } | undefined;
      if (typeof detail?.status === 'string') {
        setUserStatus(detail.status.toLowerCase());
      }
      if (detail && 'statusMessage' in detail) {
        setStatusMessage(detail.statusMessage ?? null);
      }
      if (detail && 'statusEmoji' in detail) {
        setStatusEmoji(detail.statusEmoji ?? null);
      }
    }
    window.addEventListener('user-status-change', handleStatusEvent);
    return () => window.removeEventListener('user-status-change', handleStatusEvent);
  }, []);

  function handleStatusChange(status: string) {
    const s = status.toLowerCase();
    setUserStatus(s);
    // 수동 상태(DND/INVISIBLE/IDLE/ONLINE)는 소켓으로 서버에 전파 — 서버(presence-handler)가
    // 유저 단위 override로 반영하고 DB.status를 단독 영속한다(클라 PATCH 제거: 멀티 디바이스 집계 일관성).
    window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: status.toUpperCase() } }));
  }

  function handleCustomStatus(message: string | null, emoji: string | null, expiresAt: string | null) {
    setStatusMessage(message);
    setStatusEmoji(emoji);
    fetch('/api/v1/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusMessage: message, statusEmoji: emoji, statusExpiresAt: expiresAt }),
    }).catch(() => {});
    window.dispatchEvent(new CustomEvent('user-status-change', {
      detail: { statusMessage: message, statusEmoji: emoji },
    }));
  }

  const panelRef = useRef<HTMLDivElement>(null);
  const [anchorRect, setAnchorRect] = useState<{ left: number; bottom: number } | null>(null);

  function handleTogglePopup() {
    if (!showPopup && panelRef.current) {
      const rect = panelRef.current.getBoundingClientRect();
      setAnchorRect({ left: rect.left, bottom: rect.top });
    }
    setShowPopup((v) => !v);
  }

  if (isLoading) {
    return (
      <div className="border-t border-border-strong bg-[rgb(239_239_237)] dark:bg-popover px-3 h-[60px] flex items-center">
        <div className="flex w-full items-center gap-2 px-1 py-0.5">
          <div className="h-7 w-7 animate-pulse rounded-full bg-control" />
          <div className="flex-1 min-w-0">
            <div className="h-3.5 w-20 animate-pulse rounded bg-control" />
            <div className="mt-1 h-2.5 w-14 animate-pulse rounded bg-hover" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} className="border-t border-border-strong bg-[rgb(239_239_237)] dark:bg-popover px-3 h-[60px] flex items-center">
      <div className="flex w-full items-center">
        <button
          onClick={handleTogglePopup}
          aria-label="내 프로필 설정"
          className="flex flex-1 min-w-0 items-center gap-2 rounded-md px-1 py-0.5 hover:bg-surface-hover"
        >
          <AvatarWithStatus userId={userId || undefined} name={userName} avatarUrl={resolvedAvatarUrl} status={userStatus} size="sm" showStatus={userStatus !== 'offline'} />
          <div className="flex-1 min-w-0 text-left">
            <div className="truncate text-[13px] font-medium text-foreground-bright">{userName}</div>
            <div className="truncate text-[10px] text-subtle-foreground">
              {statusMessage ? (
                <>{statusEmoji && <span className="mr-0.5">{statusEmoji}</span>}{statusMessage}</>
              ) : (
                userStatus === 'idle' ? '자리비움' : userStatus === 'dnd' ? '방해금지' : userStatus === 'invisible' ? '오프라인으로 표시' : userStatus === 'offline' ? '오프라인' : '온라인'
              )}
            </div>
          </div>
        </button>
        {selectedClassId && canEditClassSettings(enrollmentRole, session?.user?.role === 'ADMIN') && (
          <>
            <button
              onClick={() => router.push(`/c/${selectedClassId}/captures`)}
              className="ml-1 rounded p-2 text-muted-foreground hover:bg-hover hover:text-foreground-strong"
              title="클래스 모니터링"
              aria-label="클래스 모니터링 열기"
            >
              <Monitor size={16} />
            </button>
            <button
              onClick={onOpenClassSettings}
              className="ml-1 rounded p-2 text-muted-foreground hover:bg-hover hover:text-foreground-strong"
              title="설정"
              aria-label="설정 열기"
            >
              <Settings size={16} />
            </button>
          </>
        )}
      </div>

      {showPopup && (
        <UserStatusPopup
          userId={userId}
          userName={userName}
          userAvatarUrl={resolvedAvatarUrl}
          currentStatus={userStatus}
          statusMessage={statusMessage}
          statusEmoji={statusEmoji}
          anchorRect={anchorRect}
          onClose={() => setShowPopup(false)}
          onStatusChange={handleStatusChange}
          onCustomStatus={handleCustomStatus}
          onOpenProfileSettings={() => setShowProfileSettings(true)}
          onOpenGetApp={canGetApp ? () => setShowGetApp(true) : undefined}
        />
      )}

      {showGetApp && createPortal(
        <GetAppModal isOpen onClose={() => setShowGetApp(false)} />,
        document.body,
      )}

      {showProfileSettings && createPortal(
        <ProfileSettingsModal
          userId={userId}
          userName={userName}
          userEmail={session?.user?.email ?? ''}
          userRole={enrollmentRole ?? ''}
          userAvatarUrl={resolvedAvatarUrl}
          isOpen={true}
          onClose={() => setShowProfileSettings(false)}
          onUpdateProfile={() => window.location.reload()}
          onReplayTutorial={onReplayTutorial}
        />,
        document.body,
      )}
    </div>
  );
}
