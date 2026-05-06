'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { Breadcrumb } from '@/components/Breadcrumb';
import { FileText, ChevronDown, ChevronRight } from 'lucide-react';
import { formatDateKR } from '@/lib/constants';

interface AuditLogItem {
  id: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

const ACTION_TYPES = [
  'all',
  'LOGIN', 'ADMIN_LOGIN',
  'user.create', 'user.update', 'user.delete', 'user.bulk_create', 'user.reset_password',
  'user.enrollment.add', 'user.enrollment.remove',
  'CREATE_CLASS', 'class.update', 'class.delete', 'class.clone',
  'class.members.bulk_add',
  'MEMBER_ADD', 'MEMBER_REMOVE', 'MEMBER_ROLE_CHANGE',
  'CHANNEL_CREATE', 'CHANNEL_DELETE',
  'settings.update', 'recording.delete', 'broadcast.send',
  // 화상 운영 이벤트 — LiveKit webhook → AuditLog
  'VIDEO_JOIN', 'VIDEO_LEAVE',
  'VIDEO_TRACK_PUBLISH', 'VIDEO_TRACK_UNPUBLISH',
  'VIDEO_ROOM_STARTED', 'VIDEO_ROOM_FINISHED',
  'VIDEO_EGRESS_STARTED', 'VIDEO_EGRESS_UPDATED', 'VIDEO_EGRESS_ENDED',
  'VIDEO_MUTE_PARTICIPANT', 'VIDEO_DISABLE_CAMERA', 'VIDEO_DISABLE_SCREEN_SHARE',
] as const;

const ACTION_ICONS: Record<string, string> = {
  'LOGIN': '🔑', 'LOGOUT': '🚪', 'ADMIN_LOGIN': '🛡️',
  'USER_CREATE': '👤', 'USER_UPDATE': '✏️', 'USER_DELETE': '🗑️',
  'CREATE_CLASS': '📚', 'CLASS_CREATE': '📚', 'CLASS_UPDATE': '📝', 'CLASS_DELETE': '🗑️',
  'MEMBER_ADD': '➕', 'MEMBER_REMOVE': '➖', 'MEMBER_ROLE_CHANGE': '🔄',
  'CHANNEL_CREATE': '💬', 'CHANNEL_DELETE': '🗑️',
  'SETTING_UPDATE': '⚙️', 'RECORDING_START': '🔴', 'RECORDING_STOP': '⏹️',
  // dot-notation variants used in some APIs
  'user.create': '👤', 'user.update': '✏️', 'user.delete': '🗑️',
  'user.bulk_create': '👥', 'user.reset_password': '🔐',
  'user.enrollment.add': '➕', 'user.enrollment.remove': '➖',
  'class.update': '📝', 'class.delete': '🗑️', 'class.clone': '📋',
  'class.members.bulk_add': '👥',
  'settings.update': '⚙️', 'recording.delete': '🗑️',
  'broadcast.send': '📢',
  // 화상 운영
  'VIDEO_JOIN': '🎥', 'VIDEO_LEAVE': '🚪',
  'VIDEO_TRACK_PUBLISH': '📡', 'VIDEO_TRACK_UNPUBLISH': '🔕',
  'VIDEO_ROOM_STARTED': '🟢', 'VIDEO_ROOM_FINISHED': '⚫',
  'VIDEO_EGRESS_STARTED': '🔴', 'VIDEO_EGRESS_UPDATED': '🟡', 'VIDEO_EGRESS_ENDED': '⏹️',
  'VIDEO_MUTE_PARTICIPANT': '🔇', 'VIDEO_DISABLE_CAMERA': '📷', 'VIDEO_DISABLE_SCREEN_SHARE': '🖥️',
};

const ACTION_LABELS: Record<string, string> = {
  'LOGIN': '로그인', 'LOGOUT': '로그아웃', 'ADMIN_LOGIN': '관리자 로그인',
  'USER_CREATE': '유저 생성', 'USER_UPDATE': '유저 수정', 'USER_DELETE': '유저 삭제',
  'CREATE_CLASS': '클래스 생성', 'CLASS_CREATE': '클래스 생성', 'CLASS_UPDATE': '클래스 수정', 'CLASS_DELETE': '클래스 삭제',
  'MEMBER_ADD': '멤버 추가', 'MEMBER_REMOVE': '멤버 제거', 'MEMBER_ROLE_CHANGE': '역할 변경',
  'CHANNEL_CREATE': '채널 생성', 'CHANNEL_DELETE': '채널 삭제',
  'SETTING_UPDATE': '설정 변경', 'RECORDING_START': '녹화 시작', 'RECORDING_STOP': '녹화 중지',
  'user.create': '유저 생성', 'user.update': '유저 수정', 'user.delete': '유저 삭제',
  'user.bulk_create': '유저 일괄 생성', 'user.reset_password': '비밀번호 초기화',
  'user.enrollment.add': '클래스 등록', 'user.enrollment.remove': '클래스 해제',
  'class.update': '클래스 수정', 'class.delete': '클래스 삭제', 'class.clone': '클래스 복제',
  'class.members.bulk_add': '멤버 일괄 추가',
  'settings.update': '설정 변경', 'recording.delete': '녹화 삭제',
  'broadcast.send': '일괄 공지',
  // 화상 운영
  'VIDEO_JOIN': '화상 입장', 'VIDEO_LEAVE': '화상 퇴장',
  'VIDEO_TRACK_PUBLISH': '트랙 게시', 'VIDEO_TRACK_UNPUBLISH': '트랙 중단',
  'VIDEO_ROOM_STARTED': '룸 시작', 'VIDEO_ROOM_FINISHED': '룸 종료',
  'VIDEO_EGRESS_STARTED': '녹화 시작', 'VIDEO_EGRESS_UPDATED': '녹화 상태 변경', 'VIDEO_EGRESS_ENDED': '녹화 종료',
  'VIDEO_MUTE_PARTICIPANT': '마이크 끔(강제)', 'VIDEO_DISABLE_CAMERA': '카메라 끔(강제)', 'VIDEO_DISABLE_SCREEN_SHARE': '화면공유 끔(강제)',
};

function getActionColor(action: string): { bg: string; text: string } {
  const a = action.toLowerCase();
  if (a.includes('create') || a.includes('add') || a.includes('bulk')) {
    return { bg: 'bg-green-500/10 border-green-500/20', text: 'text-green-400' };
  }
  if (a.includes('delete') || a.includes('remove')) {
    return { bg: 'bg-red-500/10 border-red-500/20', text: 'text-red-400' };
  }
  if (a.includes('update') || a.includes('change') || a.includes('reset')) {
    return { bg: 'bg-blue-500/10 border-blue-500/20', text: 'text-blue-400' };
  }
  if (a.includes('login') || a.includes('logout')) {
    return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
  }
  if (a.includes('broadcast') || a.includes('send')) {
    return { bg: 'bg-orange-500/10 border-orange-500/20', text: 'text-orange-400' };
  }
  return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
}

// formatDateKR imported from @/lib/constants

function DetailsCell({ details }: { details: Record<string, unknown> | null }) {
  const [expanded, setExpanded] = useState(false);

  if (!details || Object.keys(details).length === 0) {
    return <span className="text-zinc-600">-</span>;
  }

  const entries = Object.entries(details);
  const preview = entries.slice(0, 2).map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ');

  return (
    <div className="max-w-xs">
      <button
        onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
        className="flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
      >
        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        <span>{expanded ? '접기' : '자세히'}</span>
      </button>
      {expanded ? (
        <div className="mt-2 space-y-1 rounded-lg border border-zinc-800 bg-zinc-900/60 p-2.5">
          {entries.map(([key, value]) => (
            <div key={key} className="flex gap-2 text-xs">
              <span className="shrink-0 font-medium text-zinc-400">{key}:</span>
              <span className="text-zinc-500 break-all">
                {typeof value === 'object' ? JSON.stringify(value) : String(value ?? '-')}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-0.5 truncate text-xs text-zinc-600">{preview}</p>
      )}
    </div>
  );
}

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionFilter, setActionFilter] = useState('all');
  const [userSearch, setUserSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const loadLogs = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (actionFilter !== 'all') params.set('action', actionFilter);
      if (userSearch) params.set('user', userSearch);
      if (dateFrom) params.set('from', dateFrom);
      if (dateTo) params.set('to', dateTo);
      const qs = params.toString();
      const res = await fetch(`/admin/api/v1/admin/audit${qs ? `?${qs}` : ''}`);
      if (res.ok) {
        const json = await res.json();
        setLogs(json.data ?? []);
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, [actionFilter, userSearch, dateFrom, dateTo]);

  useEffect(() => { loadLogs(); }, [loadLogs]);

  const columns: Column<AuditLogItem>[] = [
    {
      key: 'createdAt', label: '시간',
      render: (r) => (
        <span className="whitespace-nowrap text-zinc-400 text-xs">
          {formatDateKR(r.createdAt)}
        </span>
      ),
    },
    {
      key: 'user', label: '사용자',
      render: (r) => r.user ? (
        <div>
          <span className="text-white">{r.user.name}</span>
          <span className="ml-1.5 text-xs text-zinc-600">{r.user.email}</span>
        </div>
      ) : (
        <span className="text-zinc-600">시스템</span>
      ),
    },
    {
      key: 'action', label: '액션',
      render: (r) => {
        const icon = ACTION_ICONS[r.action] ?? '🔹';
        const color = getActionColor(r.action);
        return (
          <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${color.bg} ${color.text}`}>
            <span>{icon}</span>
            {ACTION_LABELS[r.action] ?? r.action}
          </span>
        );
      },
    },
    {
      key: 'target', label: '대상',
      render: (r) => <span className="text-zinc-400">{r.target ?? '-'}</span>,
    },
    {
      key: 'details', label: '상세', sortable: false,
      render: (r) => <DetailsCell details={r.details} />,
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="audit" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '감사 로그' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">감사 로그</h1>
          <p className="mt-1 text-sm text-zinc-500">시스템 활동 기록 조회</p>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            {ACTION_TYPES.map((a) => (
              <option key={a} value={a}>{a === 'all' ? '전체 액션' : (ACTION_LABELS[a] ?? a)}</option>
            ))}
          </select>

          <div className="w-56">
            <SearchInput value={userSearch} onChange={setUserSearch} placeholder="사용자 검색..." />
          </div>

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
            />
            <span className="text-zinc-600">~</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
            />
          </div>
        </div>

        <DataTable
          columns={columns}
          data={logs}
          isLoading={isLoading}
          emptyMessage="감사 로그가 없습니다"
          emptyDescription="선택한 필터 조건에 해당하는 로그가 없습니다"
          emptyIcon={FileText}
        />
      </main>
    </div>
  );
}
