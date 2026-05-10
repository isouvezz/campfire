'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { Breadcrumb } from '@/components/Breadcrumb';
import { FileText, ChevronDown, ChevronRight } from 'lucide-react';
import { formatDateKR } from '@/lib/constants';
import {
  ACTION_TYPES,
  ACTION_LABELS,
  buildAuditQueryString,
  getActionColor,
  getActionIcon,
  getActionLabel,
} from './_lib';

interface AuditLogItem {
  id: string;
  action: string;
  target: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  user: { name: string; email: string } | null;
}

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
      const qs = buildAuditQueryString({ actionFilter, userSearch, dateFrom, dateTo });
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
        const icon = getActionIcon(r.action);
        const color = getActionColor(r.action);
        return (
          <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${color.bg} ${color.text}`}>
            <span>{icon}</span>
            {getActionLabel(r.action)}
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
