'use client';

import { Hash, LogOut, Megaphone } from 'lucide-react';
import { useSession, signOut } from 'next-auth/react';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';

interface SidebarProps {
  classes: EnrollmentDto[];
  selectedClassId: string | null;
  channels: ChannelDto[];
  selectedChannelId: string | null;
  unreadCounts: Map<string, number>;
  onClassSelect: (classId: string) => void;
  onChannelSelect: (channel: ChannelDto) => void;
}

export function Sidebar({
  classes,
  selectedClassId,
  channels,
  selectedChannelId,
  unreadCounts,
  onClassSelect,
  onChannelSelect,
}: SidebarProps) {
  return (
    <aside className="flex h-full w-60 flex-col border-r border-zinc-800 bg-zinc-900">
      {/* 클래스 목록 */}
      <div className="border-b border-zinc-800 p-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">클래스</h2>
        <ul className="mt-2 space-y-1">
          {classes.map((cls) => (
            <li key={cls.classId}>
              <button
                onClick={() => onClassSelect(cls.classId)}
                className={`w-full rounded px-2 py-1.5 text-left text-sm transition-colors ${
                  selectedClassId === cls.classId
                    ? 'bg-zinc-800 text-white'
                    : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                {cls.className}
              </button>
            </li>
          ))}
          {classes.length === 0 && (
            <li className="px-2 py-1.5 text-xs text-zinc-600">등록된 클래스 없음</li>
          )}
        </ul>
      </div>

      {/* 채널 목록 */}
      <div className="flex-1 overflow-y-auto p-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">채널</h3>
        <ul className="mt-2 space-y-0.5">
          {channels.map((ch) => {
            const Icon = ch.type === 'ANNOUNCEMENT' ? Megaphone : Hash;
            const unread = unreadCounts.get(ch.id) ?? 0;
            const hasUnread = unread > 0 && selectedChannelId !== ch.id;
            return (
              <li key={ch.id} className="relative">
                {hasUnread && (
                  <div className="absolute left-0 top-1/2 h-2 w-1 -translate-y-1/2 rounded-r bg-white" />
                )}
                <button
                  onClick={() => onChannelSelect(ch)}
                  className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-sm transition-colors ${
                    selectedChannelId === ch.id
                      ? 'bg-zinc-800 text-white'
                      : hasUnread
                        ? 'font-medium text-white hover:bg-zinc-800/50'
                        : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                  }`}
                >
                  <Icon size={16} />
                  <span className="flex-1 text-left">{ch.name}</span>
                  {hasUnread && (
                    <span className="min-w-[18px] rounded-full bg-zinc-600 px-1 text-center text-[10px] font-bold text-white">
                      {unread > 99 ? '99+' : unread}
                    </span>
                  )}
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
