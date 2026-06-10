'use client';

import { useEffect, useLayoutEffect, useState } from 'react';
import { MessageSquare, AtSign, Settings, Video } from 'lucide-react';
import { ROLE_LABELS, type ClassRole } from '@campfire/shared';
import { AvatarWithStatus, getStatusLabel } from './AvatarWithStatus';
import { ProfileSettingsModal } from './ProfileSettingsModal';
import { getAvatarColor } from '@/lib/avatar-color';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useMonitorClip } from '@/features/monitor/MonitorClipContext';

interface UserProfilePopupProps {
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  userEmail?: string;
  userRole?: string;
  userStatus?: string;
  /** 현재 채널이 속한 클래스 id — 주어지면 그 클래스의 그룹만 표시(없으면 공유 클래스 전체 폴백). */
  classId?: string;
  /** 봇 계정 여부(globalRole=BOT). true면 DM 보내기·멘션 액션을 숨기고 "봇입니다"만 표시. */
  isBot?: boolean;
  currentUserId?: string;
  position?: { x: number; y: number };
  onClose: () => void;
  onSendDM: (userId: string) => void;
  onMention: (userName: string) => void;
}

function roleLabel(role?: string): string {
  if (!role) return '멤버';
  if (role === 'ADMIN') return '관리자';
  return ROLE_LABELS[role as ClassRole] ?? '멤버';
}

function roleColor(role?: string): string {
  switch (role) {
    case 'INSTRUCTOR': return 'text-yellow-700 dark:text-yellow-400 bg-yellow-400/10';
    case 'ASSISTANT': return 'text-cyan-700 dark:text-cyan-400 bg-cyan-400/10';
    case 'MANAGER': return 'text-blue-700 dark:text-blue-400 bg-blue-400/10';
    case 'MENTOR': return 'text-green-700 dark:text-green-400 bg-green-400/10';
    case 'ADMIN': return 'text-red-600 dark:text-red-400 bg-red-400/10';
    default: return 'text-muted-foreground bg-zinc-400/10';
  }
}

// 아바타 색상에서 배너 그라데이션 생성 — JIT 퍼지 방지용 정적 맵
const BANNER_GRADIENT: Record<string, string> = {
  'bg-red-600':     'from-red-700 to-red-500',
  'bg-orange-600':  'from-orange-700 to-orange-500',
  'bg-amber-600':   'from-amber-700 to-amber-500',
  'bg-emerald-600': 'from-emerald-700 to-emerald-500',
  'bg-teal-600':    'from-teal-700 to-teal-500',
  'bg-cyan-600':    'from-cyan-700 to-cyan-500',
  'bg-blue-600':    'from-blue-700 to-blue-500',
  'bg-violet-600':  'from-violet-700 to-violet-500',
  'bg-purple-600':  'from-purple-700 to-purple-500',
  'bg-pink-600':    'from-pink-700 to-pink-500',
  'bg-rose-600':    'from-rose-700 to-rose-500',
  'bg-indigo-600':  'from-indigo-700 to-indigo-500',
  'bg-control-strong':    'from-zinc-700 to-zinc-500',
};

function getBannerGradient(userId: string): string {
  const color = getAvatarColor(userId);
  return BANNER_GRADIENT[color] ?? 'from-zinc-700 to-zinc-500';
}

export function UserProfilePopup({
  userId,
  userName,
  userAvatarUrl,
  userEmail,
  userRole,
  userStatus,
  classId,
  isBot: isBotProp,
  currentUserId,
  position,
  onClose,
  onSendDM,
  onMention,
}: UserProfilePopupProps) {
  const monitorClip = useMonitorClip();
  const isSelf = userId === currentUserId;
  // 봇 판별: 명시적 isBot prop(메시지 DTO의 globalRole=BOT) 우선, 레거시로 userRole==='BOT'도 허용.
  // ALEX 등 enrollment 없는 봇은 userRole이 null이라 prop으로만 잡힌다.
  const isBot = isBotProp || userRole === 'BOT';
  const gradient = getBannerGradient(userId);
  const [showSettings, setShowSettings] = useState(false);
  const [resolvedEmail, setResolvedEmail] = useState<string | null>(userEmail ?? null);
  const [groups, setGroups] = useState<Array<{ id: string; classId: string; className: string; name: string; slug: string }>>([]);
  // viewport 클램프 — popup 실제 height 측정 후 안 넘치게 조정.
  // 초기 렌더 시엔 position.x/y 사용 (CSS-only fallback), useLayoutEffect로 실측 후 보정.
  // focusTrapRef와 popupRef 를 하나로 합침 — 동일 요소에 viewport 클램프 + 포커스 트랩 모두 적용
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  const [coords, setCoords] = useState<{ left: number | string; top: number | string }>({
    left: position ? Math.max(8, Math.min(position.x, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 296)) : '50%',
    top: position ? Math.max(8, position.y) : '50%',
  });

  useLayoutEffect(() => {
    if (!position || !focusTrapRef.current || typeof window === 'undefined') return;
    const rect = focusTrapRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = window.innerWidth - rect.width - margin;
    const maxTop = window.innerHeight - rect.height - margin;
    const left = Math.max(margin, Math.min(position.x, maxLeft));
    const top = Math.max(margin, Math.min(position.y, maxTop));
    setCoords({ left, top });
  }, [position, groups.length, resolvedEmail]);

  // Escape 키로 팝업 닫기
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // 사용자 정보 lazy fetch — email + groups 한 번에. 봇은 skip.
  useEffect(() => {
    if (isBot) return;
    let cancelled = false;
    fetch(`/api/v1/users/${userId}`)
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (cancelled) return;
        const data = (json as { data?: { email?: string; groups?: Array<{ id: string; classId: string; className: string; name: string; slug: string }> } } | null)?.data;
        if (data?.email && !resolvedEmail) setResolvedEmail(data.email);
        if (data?.groups) setGroups(data.groups);
      })
      .catch(() => { /* silent — 권한 없음/네트워크 오류 시 단순 미표시 */ });
    return () => { cancelled = true; };
  }, [userId, isBot, resolvedEmail]);

  if (showSettings && isSelf) {
    return (
      <ProfileSettingsModal
        userId={userId}
        userName={userName}
        userEmail={resolvedEmail ?? userEmail ?? ''}
        userRole={userRole ?? ''}
        userAvatarUrl={userAvatarUrl}
        isOpen={true}
        onClose={() => { setShowSettings(false); }}
        onUpdateProfile={() => {
          window.location.reload();
        }}
      />
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-50" onClick={onClose} aria-hidden />
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="사용자 프로필"
        className="fixed z-50 w-72 max-w-[90vw] max-h-[85vh] overflow-y-auto rounded-xl border border-border-strong bg-popover shadow-2xl"
        style={{
          left: coords.left,
          top: coords.top,
          ...(position ? {} : { transform: 'translate(-50%, -50%)' }),
        }}
      >
        {/* 배너 — 유저별 다른 색상 */}
        <div className={`h-[60px] bg-gradient-to-r ${gradient}`} />

        {/* 아바타 + 상태 점 */}
        <div className="relative px-4">
          <div className="absolute -top-7">
            <div className="rounded-full border-[3px] border-modal">
              <AvatarWithStatus userId={userId} name={userName} avatarUrl={userAvatarUrl} status={userStatus} size="lg" />
            </div>
          </div>
        </div>

        {/* 정보 */}
        <div className="px-4 pb-4 pt-12">
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 truncate text-lg font-semibold text-foreground-strong">{userName}</h3>
            {userRole && (
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${roleColor(userRole)}`}>
                {roleLabel(userRole)}
              </span>
            )}
            {monitorClip.canRequest && !isSelf && !isBot && (
              <button
                onClick={() => { monitorClip.request(userId, userName); onClose(); }}
                title="대상의 카메라가 켜져 있으면 약 5초 영상을 캡쳐합니다(매니저 전용)"
                aria-label="영상 캡쳐"
                className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-hover hover:text-red-500"
              >
                <Video size={15} />
              </button>
            )}
          </div>

          {!isBot && resolvedEmail && (
            <p className="mt-0.5 truncate text-xs text-subtle-foreground select-all" title={resolvedEmail}>
              {resolvedEmail}
            </p>
          )}

          <p className="mt-1 text-xs text-subtle-foreground">
            {getStatusLabel(userStatus)}
            {isSelf && ' · 내 프로필'}
          </p>

          {/* 소속 그룹 — 현재 채널 클래스(classId)의 그룹만 노출. classId 없으면(DM 등) 공유 클래스 전체 폴백.
              (api는 요청자와 공유하는 클래스 전체 그룹을 내려주므로 여기서 현재 클래스로 좁힌다.) */}
          {(() => {
            const visibleGroups = classId ? groups.filter((g) => g.classId === classId) : groups;
            return visibleGroups.length > 0 && (
            <div className="mt-3 border-t border-border-strong pt-3">
              <p className="mb-1.5 text-[10px] uppercase tracking-wide text-subtle-foreground">소속 그룹</p>
              <div className="flex flex-wrap gap-1">
                {visibleGroups.map((g) => (
                  <span
                    key={g.id}
                    className="rounded bg-orange-500/15 px-2 py-0.5 text-[11px] font-medium text-orange-700 dark:text-orange-300"
                    title={`@@${g.slug} · ${g.className}`}
                  >
                    {g.name}
                  </span>
                ))}
              </div>
            </div>
          );
          })()}

          <div className="mt-3 border-t border-border-strong pt-3">
            {isBot ? (
              <div className="text-center text-xs text-subtle-foreground">이 사용자는 봇입니다</div>
            ) : isSelf ? (
              /* 본인: 프로필 설정 */
              <button
                onClick={() => setShowSettings(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-hover px-3 py-2 text-sm text-hover-foreground transition-colors hover:bg-control hover:text-foreground-strong"
              >
                <Settings size={14} />
                <span>프로필 설정</span>
              </button>
            ) : (
              /* 타인: DM + 멘션 (영상 캡쳐는 상단 이름 옆 아이콘 버튼) */
              <>
                <div className="flex gap-2">
                  <button
                    onClick={() => { onSendDM(userId); onClose(); }}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-orange-600 px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500"
                  >
                    <MessageSquare size={14} />
                    <span>DM 보내기</span>
                  </button>
                  <button
                    onClick={() => { onMention(userName); onClose(); }}
                    className="flex items-center justify-center rounded-md bg-hover px-3 py-2 text-sm text-hover-foreground transition-colors hover:bg-control hover:text-foreground-strong"
                    title="멘션"
                  >
                    <AtSign size={14} />
                  </button>
                </div>
                {monitorClip.canViewClips && (
                  <button
                    onClick={() => { monitorClip.viewClips(); onClose(); }}
                    className="mt-2 w-full text-center text-xs text-muted-foreground transition-colors hover:text-foreground-strong hover:underline"
                  >
                    이전 캡쳐 클립 보기
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

// 클릭 가능한 유저 래퍼
interface ClickableUserProps {
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  userRole?: string;
  userStatus?: string;
  /** 현재 채널 클래스 id — 프로필 팝업의 소속 그룹을 이 클래스로 한정. */
  classId?: string;
  isBot?: boolean;
  currentUserId?: string;
  children: React.ReactNode;
  onSendDM: (userId: string) => void;
  onMention: (userName: string) => void;
}

export function ClickableUser({ userId, userName, userAvatarUrl, userRole, userStatus, classId, isBot, currentUserId, children, onSendDM, onMention }: ClickableUserProps) {
  const [popup, setPopup] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <span
        className="cursor-pointer hover:underline"
        onClick={(e) => setPopup({ x: e.clientX, y: e.clientY })}
      >
        {children}
      </span>
      {popup && (
        <UserProfilePopup
          userId={userId}
          userName={userName}
          userAvatarUrl={userAvatarUrl}
          userRole={userRole}
          userStatus={userStatus}
          classId={classId}
          isBot={isBot}
          currentUserId={currentUserId}
          position={popup}
          onClose={() => setPopup(null)}
          onSendDM={onSendDM}
          onMention={onMention}
        />
      )}
    </>
  );
}
