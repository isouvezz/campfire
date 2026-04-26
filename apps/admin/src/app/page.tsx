'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import {
  LayoutDashboard, Users, BookOpen, Activity, RefreshCw,
  LogIn, UserPlus, UserMinus, Shield, Settings, Trash2,
  Plus, Megaphone, ArrowRight,
} from 'lucide-react';

interface Stats {
  userCount: number;
  instructorCount: number;
  studentCount: number;
  classCount: number;
  channelCount: number;
  messageCount: number;
  todayMessages: number;
  activeConnections: number;
}

interface AuditEntry {
  id: string;
  action: string;
  target: string | null;
  createdAt: string;
  user: { name: string } | null;
  details: Record<string, unknown> | null;
}

interface ClassSummary {
  id: string;
  name: string;
  isArchived: boolean;
  _count: { enrollments: number };
  enrollments: Array<{ user: { name: string }; role: string }>;
}

function StatCard({ label, value, icon: Icon, color }: { label: string; value: number | string; icon: React.ElementType; color: string }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5 transition-colors hover:border-zinc-700">
      <div className="flex items-center gap-2 text-zinc-500">
        <Icon size={16} className={color} />
        <span className="text-xs font-medium uppercase tracking-wider">{label}</span>
      </div>
      <div className="mt-3 text-3xl font-bold text-white">{typeof value === 'number' ? value.toLocaleString() : value}</div>
    </div>
  );
}

const ACTION_ICONS: Record<string, React.ElementType> = {
  LOGIN: LogIn,
  LOGOUT: LogIn,
  ADMIN_LOGIN: Shield,
  USER_CREATE: UserPlus,
  CREATE_USER: UserPlus,
  USER_DELETE: UserMinus,
  DELETE_USER: UserMinus,
  USER_UPDATE: Users,
  CLASS_CREATE: BookOpen,
  CREATE_CLASS: BookOpen,
  CLASS_UPDATE: Settings,
  CLASS_DELETE: Trash2,
  MEMBER_ADD: UserPlus,
  MEMBER_REMOVE: UserMinus,
  CHANNEL_CREATE: Plus,
  CHANNEL_DELETE: Trash2,
  SETTING_UPDATE: Settings,
};

function relativeTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `${seconds}초 전`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}

function actionDescription(action: string): string {
  const map: Record<string, string> = {
    LOGIN: '로그인',
    LOGOUT: '로그아웃',
    ADMIN_LOGIN: '관리자 로그인',
    USER_CREATE: '유저 생성',
    CREATE_USER: '유저 생성',
    USER_DELETE: '유저 삭제',
    DELETE_USER: '유저 삭제',
    USER_UPDATE: '유저 수정',
    CLASS_CREATE: '클래스 생성',
    CREATE_CLASS: '클래스 생성',
    CLASS_UPDATE: '클래스 수정',
    CLASS_DELETE: '클래스 삭제',
    MEMBER_ADD: '멤버 추가',
    MEMBER_REMOVE: '멤버 제거',
    CHANNEL_CREATE: '채널 생성',
    CHANNEL_DELETE: '채널 삭제',
    SETTING_UPDATE: '설정 변경',
  };
  return map[action] ?? action;
}

export default function AdminDashboard() {
  const { data: session } = useSession();
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [classesLoading, setClassesLoading] = useState(true);

  useEffect(() => {
    if (session && session.user?.role !== 'ADMIN') router.push('/login');
  }, [session, router]);

  const loadStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/stats');
      if (res.ok) setStats((await res.json()).data);
    } catch { /* ignore */ }
    setIsLoading(false);
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/audit?limit=10');
      if (res.ok) {
        const json = await res.json();
        setAuditLogs(json.data ?? []);
      }
    } catch { /* ignore */ }
    setAuditLoading(false);
  }, []);

  const loadClasses = useCallback(async () => {
    setClassesLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses(json.data ?? []);
      }
    } catch { /* ignore */ }
    setClassesLoading(false);
  }, []);

  useEffect(() => { loadStats(); loadAudit(); loadClasses(); }, [loadStats, loadAudit, loadClasses]);

  const loadAll = useCallback(() => {
    loadStats();
    loadAudit();
    loadClasses();
  }, [loadStats, loadAudit, loadClasses]);

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="dashboard" />
      <main className="flex-1 p-8">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">대시보드</h1>
            <p className="mt-1 text-sm text-zinc-500">시스템 현황 및 통계</p>
          </div>
          <button onClick={loadAll} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            <span>새로고침</span>
          </button>
        </div>

        {/* Stats Grid */}
        {isLoading && !stats ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
                <div className="h-3 w-16 rounded bg-zinc-700" />
                <div className="mt-4 h-8 w-12 rounded bg-zinc-700" />
              </div>
            ))}
          </div>
        ) : stats ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <StatCard label="전체 유저" value={stats.userCount} icon={Users} color="text-blue-400" />
            <StatCard label="강사" value={stats.instructorCount} icon={Users} color="text-yellow-400" />
            <StatCard label="수강생" value={stats.studentCount} icon={Users} color="text-green-400" />
            <StatCard label="활성 클래스" value={stats.classCount} icon={BookOpen} color="text-purple-400" />
            <StatCard label="전체 메시지" value={stats.messageCount} icon={Activity} color="text-zinc-400" />
            <StatCard label="오늘 메시지" value={stats.todayMessages} icon={Activity} color="text-orange-400" />
            <StatCard label="채널 수" value={stats.channelCount} icon={LayoutDashboard} color="text-cyan-400" />
            <StatCard label="접속 중" value={stats.activeConnections} icon={Activity} color="text-emerald-400" />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
            <LayoutDashboard size={40} className="mb-3 opacity-30" />
            <p className="text-sm">통계를 불러올 수 없습니다</p>
            <button onClick={loadStats} className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-500">다시 시도</button>
          </div>
        )}

        {/* Quick Actions + Recent Activity / Class Overview */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left column: Activity Feed */}
          <div className="lg:col-span-2 space-y-6">
            {/* Recent Activity Feed */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">최근 활동</h2>
                <button
                  onClick={() => router.push('/audit')}
                  className="flex items-center gap-1 text-xs text-zinc-500 hover:text-orange-400"
                >
                  전체 보기 <ArrowRight size={12} />
                </button>
              </div>
              {auditLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex animate-pulse items-center gap-3">
                      <div className="h-8 w-8 rounded-lg bg-zinc-700" />
                      <div className="flex-1">
                        <div className="h-3 w-48 rounded bg-zinc-700" />
                        <div className="mt-1 h-2 w-24 rounded bg-zinc-700" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : auditLogs.length > 0 ? (
                <div className="space-y-1">
                  {auditLogs.map((log) => {
                    const Icon = ACTION_ICONS[log.action] ?? Activity;
                    return (
                      <div
                        key={log.id}
                        className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-800/50"
                      >
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zinc-800">
                          <Icon size={14} className="text-zinc-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-zinc-200">
                              {log.user?.name ?? '시스템'}
                            </span>
                            <span className="text-xs text-zinc-500">
                              {actionDescription(log.action)}
                            </span>
                            {log.target && (
                              <span className="truncate text-xs text-zinc-600">
                                {log.target}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="shrink-0 text-xs text-zinc-600">
                          {relativeTime(log.createdAt)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-zinc-600">최근 활동이 없습니다</p>
              )}
            </div>

            {/* Class Overview Table */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">클래스 현황</h2>
                <button
                  onClick={() => router.push('/classes')}
                  className="flex items-center gap-1 text-xs text-zinc-500 hover:text-orange-400"
                >
                  전체 보기 <ArrowRight size={12} />
                </button>
              </div>
              {classesLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="flex animate-pulse items-center gap-3 py-2">
                      <div className="h-4 w-32 rounded bg-zinc-700" />
                      <div className="h-4 w-20 rounded bg-zinc-700" />
                      <div className="h-4 w-12 rounded bg-zinc-700" />
                    </div>
                  ))}
                </div>
              ) : classes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-zinc-700/50 text-left text-xs text-zinc-500">
                        <th className="pb-2 pr-4 font-medium">이름</th>
                        <th className="pb-2 pr-4 font-medium">강사</th>
                        <th className="pb-2 pr-4 font-medium text-right">멤버 수</th>
                        <th className="pb-2 font-medium">상태</th>
                      </tr>
                    </thead>
                    <tbody>
                      {classes.map((cls) => {
                        const instructors = cls.enrollments
                          ?.filter((e) => e.role === 'INSTRUCTOR')
                          .map((e) => e.user.name)
                          .join(', ') || '-';
                        return (
                          <tr
                            key={cls.id}
                            onClick={() => router.push(`/classes/${cls.id}`)}
                            className="cursor-pointer border-b border-zinc-800/30 transition-colors hover:bg-zinc-800/40"
                          >
                            <td className="py-2.5 pr-4 font-medium text-white">{cls.name}</td>
                            <td className="py-2.5 pr-4 text-zinc-400">{instructors}</td>
                            <td className="py-2.5 pr-4 text-right text-zinc-400">
                              {cls._count?.enrollments ?? 0}
                            </td>
                            <td className="py-2.5">
                              <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${
                                cls.isArchived
                                  ? 'bg-zinc-700 text-zinc-400'
                                  : 'bg-green-500/10 text-green-400'
                              }`}>
                                {cls.isArchived ? '보관됨' : '활성'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="py-6 text-center text-sm text-zinc-600">클래스가 없습니다</p>
              )}
            </div>
          </div>

          {/* Right column: Quick Actions */}
          <div>
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">빠른 작업</h2>
              <div className="space-y-2">
                <button
                  onClick={() => router.push('/classes')}
                  className="flex w-full items-center gap-3 rounded-lg border border-zinc-700/50 bg-zinc-800/50 px-4 py-3 text-left text-sm text-zinc-300 transition-colors hover:border-orange-500/30 hover:bg-orange-600/5 hover:text-white"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-purple-500/10">
                    <BookOpen size={16} className="text-purple-400" />
                  </div>
                  <div>
                    <div className="font-medium">클래스 생성</div>
                    <div className="text-xs text-zinc-500">새 클래스를 만들고 멤버를 추가합니다</div>
                  </div>
                </button>
                <button
                  onClick={() => router.push('/users')}
                  className="flex w-full items-center gap-3 rounded-lg border border-zinc-700/50 bg-zinc-800/50 px-4 py-3 text-left text-sm text-zinc-300 transition-colors hover:border-orange-500/30 hover:bg-orange-600/5 hover:text-white"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/10">
                    <UserPlus size={16} className="text-blue-400" />
                  </div>
                  <div>
                    <div className="font-medium">유저 추가</div>
                    <div className="text-xs text-zinc-500">새 유저를 생성하거나 CSV로 가져옵니다</div>
                  </div>
                </button>
                <button
                  onClick={() => router.push('/broadcast')}
                  className="flex w-full items-center gap-3 rounded-lg border border-zinc-700/50 bg-zinc-800/50 px-4 py-3 text-left text-sm text-zinc-300 transition-colors hover:border-orange-500/30 hover:bg-orange-600/5 hover:text-white"
                >
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-orange-500/10">
                    <Megaphone size={16} className="text-orange-400" />
                  </div>
                  <div>
                    <div className="font-medium">일괄 공지</div>
                    <div className="text-xs text-zinc-500">선택한 클래스에 메시지를 전송합니다</div>
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
