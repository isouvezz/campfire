'use client';

import Link from 'next/link';
import { signOut } from 'next-auth/react';
import {
  LayoutDashboard,
  Users,
  BookOpen,
  Video,
  FileText,
  Activity,
  Settings,
  Megaphone,
  LogOut,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: '대시보드', href: '/admin', icon: LayoutDashboard },
  { id: 'classes', label: '클래스 관리', href: '/admin/classes', icon: BookOpen },
  { id: 'users', label: '인력 관리', href: '/admin/users', icon: Users },
  { id: 'recordings', label: '녹화 관리', href: '/admin/recordings', icon: Video },
  { id: 'monitoring', label: '서버 모니터링', href: '/admin/monitoring', icon: Activity },
  { id: 'audit', label: '감사 로그', href: '/admin/audit', icon: FileText },
  { id: 'broadcast', label: '일괄 공지', href: '/admin/broadcast', icon: Megaphone },
  { id: 'settings', label: '시스템 설정', href: '/admin/settings', icon: Settings },
] as const;

export function AdminSidebar({ active }: { active: string }) {
  return (
    <aside className="flex w-56 flex-col border-r border-zinc-800 bg-[#1e1f22]">
      {/* 로고 */}
      <div className="flex items-center gap-2 border-b border-zinc-800 px-5 py-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-orange-700 text-sm">
          🔧
        </div>
        <div>
          <div className="text-sm font-bold text-white">Campfire</div>
          <div className="text-[10px] text-zinc-500">Administration</div>
        </div>
      </div>

      {/* 네비게이션 */}
      <nav className="flex-1 space-y-0.5 p-3">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <Link
              key={item.id}
              href={item.href}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-all duration-150 ${
                isActive
                  ? 'bg-orange-600/15 text-orange-400 font-medium'
                  : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
              }`}
            >
              <Icon size={16} className={isActive ? 'text-orange-400' : 'text-zinc-500'} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* 하단 로그아웃 */}
      <div className="border-t border-zinc-800 p-3">
        <button
          onClick={() => signOut({ callbackUrl: '/admin/login' })}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-red-400"
        >
          <LogOut size={16} />
          <span>로그아웃</span>
        </button>
      </div>
    </aside>
  );
}
