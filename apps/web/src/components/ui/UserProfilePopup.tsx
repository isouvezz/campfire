'use client';

import { useState } from 'react';
import { MessageSquare, AtSign } from 'lucide-react';

interface UserProfilePopupProps {
  userId: string;
  userName: string;
  userRole?: string;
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

export function UserProfilePopup({
  userId,
  userName,
  userRole,
  position,
  onClose,
  onSendDM,
  onMention,
}: UserProfilePopupProps) {
  return (
    <>
      <div className="fixed inset-0 z-50" onClick={onClose} />
      <div
        className="fixed z-50 w-72 rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        style={{
          left: position ? Math.min(position.x, window.innerWidth - 300) : '50%',
          top: position ? Math.min(position.y, window.innerHeight - 250) : '50%',
          ...(position ? {} : { transform: 'translate(-50%, -50%)' }),
        }}
      >
        {/* 배너 */}
        <div className="h-16 rounded-t-lg bg-gradient-to-r from-orange-600 to-orange-500" />

        {/* 아바타 */}
        <div className="relative px-4">
          <div className="absolute -top-8 flex h-16 w-16 items-center justify-center rounded-full border-4 border-zinc-900 bg-orange-700 text-xl font-bold text-white">
            {userName.charAt(0)}
          </div>
        </div>

        {/* 정보 */}
        <div className="px-4 pb-4 pt-10">
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-semibold text-white">{userName}</h3>
            <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${roleColor(userRole)}`}>
              {roleLabel(userRole)}
            </span>
          </div>

          <div className="mt-3 border-t border-zinc-800 pt-3">
            <div className="flex gap-2">
              <button
                onClick={() => { onSendDM(userId); onClose(); }}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-zinc-800 px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
              >
                <MessageSquare size={14} />
                <span>DM 보내기</span>
              </button>
              <button
                onClick={() => { onMention(userName); onClose(); }}
                className="flex items-center justify-center gap-1.5 rounded-md bg-zinc-800 px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
              >
                <AtSign size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

// 유저 이름/아바타에 연결할 클릭 가능한 래퍼
interface ClickableUserProps {
  userId: string;
  userName: string;
  userRole?: string;
  children: React.ReactNode;
  onSendDM: (userId: string) => void;
  onMention: (userName: string) => void;
}

export function ClickableUser({ userId, userName, userRole, children, onSendDM, onMention }: ClickableUserProps) {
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
          position={popup}
          onClose={() => setPopup(null)}
          onSendDM={onSendDM}
          onMention={onMention}
        />
      )}
    </>
  );
}
