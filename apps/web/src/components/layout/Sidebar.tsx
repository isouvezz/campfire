'use client';

import { Hash, LogOut, MessageSquare, Users } from 'lucide-react';
import { useSession, signOut } from 'next-auth/react';

interface SidebarProps {
  className?: string;
}

const PLACEHOLDER_CLASSES = [
  { id: '1', name: 'Frontend 부트캠프 7기' },
  { id: '2', name: 'Backend 심화' },
  { id: '3', name: 'AI/ML 입문' },
];

const PLACEHOLDER_CHANNELS = [
  { id: '1', name: '일반', icon: Hash },
  { id: '2', name: '공지', icon: MessageSquare },
  { id: '3', name: '질문', icon: Users },
];

export function Sidebar({ className }: SidebarProps) {
  return (
    <aside className={`flex h-full w-60 flex-col border-r border-zinc-800 bg-zinc-900 ${className ?? ''}`}>
      {/* 클래스 선택 */}
      <div className="border-b border-zinc-800 p-3">
        <h2 className="text-sm font-semibold text-zinc-400">클래스</h2>
        <ul className="mt-2 space-y-1">
          {PLACEHOLDER_CLASSES.map((cls) => (
            <li key={cls.id}>
              <button className="w-full rounded px-2 py-1.5 text-left text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white">
                {cls.name}
              </button>
            </li>
          ))}
        </ul>
      </div>

      {/* 채널 목록 */}
      <div className="flex-1 overflow-y-auto p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">채널</h3>
        <ul className="mt-2 space-y-0.5">
          {PLACEHOLDER_CHANNELS.map((ch) => {
            const Icon = ch.icon;
            return (
              <li key={ch.id}>
                <button className="flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-white">
                  <Icon size={16} />
                  <span>{ch.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      {/* 사용자 영역 */}
      <UserPanel />
    </aside>
  );
}

function UserPanel() {
  const { data: session } = useSession();
  const userName = session?.user?.name ?? '사용자';

  return (
    <div className="border-t border-zinc-800 p-3">
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-700 text-xs font-bold text-white">
          {userName.charAt(0)}
        </div>
        <div className="flex-1 truncate text-sm text-zinc-300">{userName}</div>
        <button
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
          title="로그아웃"
        >
          <LogOut size={16} />
        </button>
      </div>
    </div>
  );
}
