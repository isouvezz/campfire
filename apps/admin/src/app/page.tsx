'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { LayoutDashboard, Users, BookOpen, Activity, RefreshCw } from 'lucide-react';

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

export default function AdminDashboard() {
  const { data: session } = useSession();
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (session && session.user?.role !== 'ADMIN') router.push('/admin/login');
  }, [session, router]);

  const loadStats = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/stats');
      if (res.ok) setStats((await res.json()).data);
    } catch { /* ignore */ }
    setIsLoading(false);
  }, []);

  useEffect(() => { loadStats(); }, [loadStats]);

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="dashboard" />
      <main className="flex-1 p-8">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">대시보드</h1>
            <p className="mt-1 text-sm text-zinc-500">시스템 현황 및 통계</p>
          </div>
          <button onClick={loadStats} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            <span>새로고침</span>
          </button>
        </div>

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
      </main>
    </div>
  );
}
