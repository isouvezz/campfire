'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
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
  PanelLeftClose,
  PanelLeftOpen,
  User,
  Bug,
  Lock,
  ShieldAlert,
  // [LOUNGE-DISABLED 2026-05-26] 라운지 채팅 nav 전용 import — MessageSquare,
  Clock,
  FlaskConical,
} from 'lucide-react';

const NAV_ITEMS = [
  { id: 'dashboard', label: '대시보드', href: '/', icon: LayoutDashboard, badge: 0 },
  { id: 'classes', label: '클래스 관리', href: '/classes', icon: BookOpen, badge: 0 },
  { id: 'users', label: '유저 관리', href: '/users', icon: Users, badge: 0 },
  { id: 'recordings', label: '녹화 관리', href: '/recordings', icon: Video, badge: 0 },
  { id: 'cron-jobs', label: 'Cron 관리', href: '/cron-jobs', icon: Clock, badge: 0 },
  { id: 'server-health', label: '서버 헬스', href: '/server-health', icon: Activity, badge: 0 },
  { id: 'load-test', label: '부하 테스트', href: '/load-test', icon: FlaskConical, badge: 0 },
  { id: 'activity', label: '활동 모니터링', href: '/activity', icon: Activity, badge: 0 },
  { id: 'audit', label: '감사 로그', href: '/audit', icon: FileText, badge: 0 },
  { id: 'client-log', label: '클라이언트 로그', href: '/client-log', icon: Bug, badge: 0 },
  { id: 'broadcast', label: '일괄 공지', href: '/broadcast', icon: Megaphone, badge: 0 },
  { id: 'private-channels', label: '비밀 채널 audit', href: '/private-channels', icon: Lock, badge: 0 },
  { id: 'reports', label: '신고함', href: '/reports', icon: ShieldAlert, badge: 0 },
  // [LOUNGE-DISABLED 2026-05-26] 라운지 기능 보류 — 어드민 nav 비활성화. 재활성화: 아래 줄 복원 + MessageSquare import 복원.
  // { id: 'lounge-chat', label: '라운지 채팅', href: '/lounge-chat', icon: MessageSquare, badge: 0 },
  { id: 'settings', label: '시스템 설정', href: '/settings', icon: Settings, badge: 0 },
] as const;

export function AdminSidebar({ active }: { active: string }) {
  const [collapsedManual, setCollapsedManual] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const { data: session } = useSession();

  // 모바일(<768px)에서는 자동 collapsed — main 영역을 더 확보. 데스크탑에서만 사용자 토글 가능.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const collapsed = isMobile || collapsedManual;
  const setCollapsed = (next: boolean) => {
    if (!isMobile) setCollapsedManual(next);
  };

  return (
    <aside
      className={`flex flex-col border-r border-zinc-800 bg-[#1e1f22] transition-all duration-200 ${
        collapsed ? 'w-14' : 'w-56'
      }`}
    >
      {/* Logo + Collapse toggle */}
      <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-4">
        {!collapsed && (
          <div className="flex items-center gap-2 pl-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-orange-700 text-sm">
              🔧
            </div>
            <div>
              <div className="text-sm font-bold text-white">Campfire</div>
              <div className="text-[10px] text-zinc-500">Administration</div>
            </div>
          </div>
        )}
        {!isMobile && (
          <button
            onClick={() => setCollapsed(!collapsed)}
            className={`rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300 ${
              collapsed ? 'mx-auto' : ''
            }`}
            title={collapsed ? '사이드바 열기' : '사이드바 닫기'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav className="flex-1 space-y-0.5 p-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <div key={item.id} className="relative group">
              <Link
                href={item.href}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-all duration-150 ${
                  isActive
                    ? 'bg-orange-600/15 text-orange-400 font-medium'
                    : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
                } ${collapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon size={16} className={`shrink-0 ${isActive ? 'text-orange-400' : 'text-zinc-500'}`} />
                {!collapsed && (
                  <span className="flex-1">{item.label}</span>
                )}
                {!collapsed && item.badge > 0 && (
                  <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-orange-600 px-1.5 text-[10px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
                {collapsed && item.badge > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-600 px-1 text-[9px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </Link>
              {/* Tooltip when collapsed */}
              {collapsed && (
                <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  {item.label}
                  {item.badge > 0 && (
                    <span className="ml-1.5 rounded-full bg-orange-600 px-1 text-[10px] text-white">
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Current user info + Logout */}
      <div className="border-t border-zinc-800 p-2">
        {/* User info */}
        {session?.user && (
          <div className={`mb-1 rounded-lg px-3 py-2 ${collapsed ? 'flex justify-center' : ''}`}>
            {collapsed ? (
              <div className="group relative">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-orange-600/20 text-xs font-medium text-orange-400">
                  {session.user.name?.charAt(0) ?? <User size={12} />}
                </div>
                <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  {session.user.name ?? '관리자'}
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-600/20 text-xs font-medium text-orange-400">
                  {session.user.name?.charAt(0) ?? <User size={12} />}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-zinc-300">{session.user.name ?? '관리자'}</div>
                  <div className="truncate text-[10px] text-zinc-600">{session.user.email ?? ''}</div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Logout */}
        <div className="relative group">
          <button
            onClick={() => signOut({ callbackUrl: '/login' })}
            className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-500 transition-colors hover:bg-zinc-800/60 hover:text-red-400 ${
              collapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut size={16} className="shrink-0" />
            {!collapsed && <span>로그아웃</span>}
          </button>
          {collapsed && (
            <div className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 -translate-y-1/2 whitespace-nowrap rounded-md bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-200 opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
              로그아웃
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
