'use client';

import { useState } from 'react';
import { MessageSquare, AtSign, Settings } from 'lucide-react';
import { Avatar } from './Avatar';
import { ProfileSettingsModal } from './ProfileSettingsModal';
import { getAvatarColor } from '@/lib/avatar-color';

interface UserProfilePopupProps {
  userId: string;
  userName: string;
  userEmail?: string;
  userRole?: string;
  userStatus?: string;
  currentUserId?: string;
  position?: { x: number; y: number };
  onClose: () => void;
  onSendDM: (userId: string) => void;
  onMention: (userName: string) => void;
}

function roleLabel(role?: string): string {
  switch (role) {
    case 'INSTRUCTOR': return '강사';
    case 'TA': return '조교';
    case 'STUDENT': return '수강생';
    case 'ADMIN': return '관리자';
    default: return '멤버';
  }
}

function roleColor(role?: string): string {
  switch (role) {
    case 'INSTRUCTOR': return 'text-yellow-400 bg-yellow-400/10';
    case 'TA': return 'text-purple-400 bg-purple-400/10';
    case 'ADMIN': return 'text-red-400 bg-red-400/10';
    default: return 'text-zinc-400 bg-zinc-400/10';
  }
}

// 아바타 색상에서 배너 그라데이션 생성
function getBannerGradient(userId: string): string {
  const color = getAvatarColor(userId);
  // bg-xxx-600 → from-xxx-600 to-xxx-500 변환
  const base = color.replace('bg-', '');
  const from = base.replace('-600', '-700');
  const to = base.replace('-600', '-500');
  return `from-${from} to-${to}`;
}

export function UserProfilePopup({
  userId,
  userName,
  userEmail,
  userRole,
  userStatus,
  currentUserId,
  position,
  onClose,
  onSendDM,
  onMention,
}: UserProfilePopupProps) {
  const isSelf = userId === currentUserId;
  const gradient = getBannerGradient(userId);
  const [showSettings, setShowSettings] = useState(false);

  if (showSettings && isSelf) {
    return (
      <ProfileSettingsModal
        userId={userId}
        userName={userName}
        userEmail={userEmail ?? ''}
        userRole={userRole ?? ''}
        isOpen={true}
        onClose={() => { setShowSettings(false); onClose(); }}
        onUpdateName={(_newName) => {
          // 세션에 반영하기 위해 페이지 데이터 갱신
          window.location.reload();
        }}
      />
    );
  }

  return (
    <>
      <div className="fixed inset-0 z-50" onClick={onClose} />
      <div
        className="fixed z-50 w-72 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        style={{
          left: position ? Math.min(position.x, window.innerWidth - 300) : '50%',
          top: position ? Math.min(position.y, window.innerHeight - 280) : '50%',
          ...(position ? {} : { transform: 'translate(-50%, -50%)' }),
        }}
      >
        {/* 배너 — 유저별 다른 색상 */}
        <div className={`h-[60px] bg-gradient-to-r ${gradient}`} />

        {/* 아바타 + 상태 점 */}
        <div className="relative px-4">
          <div className="absolute -top-7">
            <div className="relative rounded-full border-[3px] border-zinc-900">
              <Avatar userId={userId} name={userName} size="lg" />
              {(() => {
                const st = userStatus ?? 'offline';
                const c = st === 'online' ? 'bg-green-500' : st === 'idle' ? 'bg-yellow-500' : st === 'dnd' ? 'bg-red-500' : 'bg-zinc-500';
                return <div className={`absolute -bottom-0.5 -right-0.5 h-4 w-4 rounded-full border-[3px] border-zinc-900 ${c}`} />;
              })()}
            </div>
          </div>
        </div>

        {/* 정보 */}
        <div className="px-4 pb-4 pt-12">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold text-white">{userName}</h3>
            {userRole && (
              <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${roleColor(userRole)}`}>
                {roleLabel(userRole)}
              </span>
            )}
          </div>

          <p className="mt-1 text-xs text-zinc-500">
            {userStatus === 'online' ? '온라인' : userStatus === 'idle' ? '자리비움' : userStatus === 'dnd' ? '방해금지' : '오프라인'}
            {isSelf && ' · 내 프로필'}
          </p>

          <div className="mt-3 border-t border-zinc-800 pt-3">
            {userRole === 'BOT' ? (
              <div className="text-center text-xs text-zinc-500">이 사용자는 봇입니다</div>
            ) : isSelf ? (
              /* 본인: 프로필 설정 */
              <button
                onClick={() => setShowSettings(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-zinc-800 px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
              >
                <Settings size={14} />
                <span>프로필 설정</span>
              </button>
            ) : (
              /* 타인: DM + 멘션 */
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
                  className="flex items-center justify-center rounded-md bg-zinc-800 px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
                  title="멘션"
                >
                  <AtSign size={14} />
                </button>
              </div>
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
  userRole?: string;
  userStatus?: string;
  currentUserId?: string;
  children: React.ReactNode;
  onSendDM: (userId: string) => void;
  onMention: (userName: string) => void;
}

export function ClickableUser({ userId, userName, userRole, userStatus, currentUserId, children, onSendDM, onMention }: ClickableUserProps) {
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
          userRole={userRole}
          userStatus={userStatus}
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
