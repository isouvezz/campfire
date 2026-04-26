'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { SearchInput } from '@/components/SearchInput';
import { Breadcrumb } from '@/components/Breadcrumb';
import { FileText, ChevronDown, ChevronRight } from 'lucide-react';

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
  'USER_CREATE',
  'USER_UPDATE',
  'USER_DELETE',
  'CLASS_CREATE',
  'CLASS_UPDATE',
  'CLASS_DELETE',
  'MEMBER_ADD',
  'MEMBER_REMOVE',
  'CHANNEL_CREATE',
  'CHANNEL_DELETE',
  'SETTING_UPDATE',
  'LOGIN',
  'LOGOUT',
] as const;

const ACTION_ICONS: Record<string, string> = {
  LOGIN: '\uD83D\uDD11',
  LOGOUT: '\uD83D\uDEAA',
  ADMIN_LOGIN: '\uD83D\uDEE1\uFE0F',
  USER_CREATE: '\uD83D\uDC64',
  USER_UPDATE: '\u270F\uFE0F',
  USER_DELETE: '\uD83D\uDDD1\uFE0F',
  CLASS_CREATE: '\uD83D\uDCDA',
  CLASS_UPDATE: '\uD83D\uDCDD',
  CLASS_DELETE: '\uD83D\uDDD1\uFE0F',
  MEMBER_ADD: '\u2795',
  MEMBER_REMOVE: '\u2796',
  CHANNEL_CREATE: '\uD83D\uDCAC',
  CHANNEL_DELETE: '\uD83D\uDDD1\uFE0F',
  SETTING_UPDATE: '\u2699\uFE0F',
  RECORDING_START: '\uD83D\uDD34',
  RECORDING_STOP: '\u23F9\uFE0F',
};

function getActionColor(action: string): { bg: string; text: string } {
  if (action.includes('CREATE') || action.includes('ADD')) {
    return { bg: 'bg-green-500/10 border-green-500/20', text: 'text-green-400' };
  }
  if (action.includes('DELETE') || action.includes('REMOVE')) {
    return { bg: 'bg-red-500/10 border-red-500/20', text: 'text-red-400' };
  }
  if (action.includes('UPDATE')) {
    return { bg: 'bg-blue-500/10 border-blue-500/20', text: 'text-blue-400' };
  }
  if (action.includes('LOGIN') || action.includes('LOGOUT')) {
    return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
  }
  return { bg: 'bg-zinc-500/10 border-zinc-500/20', text: 'text-zinc-400' };
}

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours < 12 ? '\uC624\uC804' : '\uC624\uD6C4';
  const displayHour = hours % 12 || 12;
  return `${month}\uC6D4 ${day}\uC77C ${ampm} ${displayHour}:${minutes}`;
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
        <span>{expanded ? '\uC811\uAE30' : '\uC790\uC138\uD788'}</span>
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
      key: 'createdAt', label: '\uC2DC\uAC04',
      render: (r) => (
        <span className="whitespace-nowrap text-zinc-400 text-xs">
          {formatDate(r.createdAt)}
        </span>
      ),
    },
    {
      key: 'user', label: '\uC0AC\uC6A9\uC790',
      render: (r) => r.user ? (
        <div>
          <span className="text-white">{r.user.name}</span>
          <span className="ml-1.5 text-xs text-zinc-600">{r.user.email}</span>
        </div>
      ) : (
        <span className="text-zinc-600">\uC2DC\uC2A4\uD15C</span>
      ),
    },
    {
      key: 'action', label: '\uC561\uC158',
      render: (r) => {
        const icon = ACTION_ICONS[r.action] ?? '\uD83D\uDD39';
        const color = getActionColor(r.action);
        return (
          <span className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${color.bg} ${color.text}`}>
            <span>{icon}</span>
            {r.action}
          </span>
        );
      },
    },
    {
      key: 'target', label: '\uB300\uC0C1',
      render: (r) => <span className="text-zinc-400">{r.target ?? '-'}</span>,
    },
    {
      key: 'details', label: '\uC0C1\uC138', sortable: false,
      render: (r) => <DetailsCell details={r.details} />,
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="audit" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '감사 로그' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">\uAC10\uC0AC \uB85C\uADF8</h1>
          <p className="mt-1 text-sm text-zinc-500">\uC2DC\uC2A4\uD15C \uD65C\uB3D9 \uAE30\uB85D \uC870\uD68C</p>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-3">
          <select
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white focus:border-zinc-500 focus:outline-none"
          >
            {ACTION_TYPES.map((a) => (
              <option key={a} value={a}>{a === 'all' ? '\uC804\uCCB4 \uC561\uC158' : a}</option>
            ))}
          </select>

          <div className="w-56">
            <SearchInput value={userSearch} onChange={setUserSearch} placeholder="\uC0AC\uC6A9\uC790 \uAC80\uC0C9..." />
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
          emptyMessage="\uAC10\uC0AC \uB85C\uADF8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4"
          emptyDescription="\uC120\uD0DD\uD55C \uD544\uD130 \uC870\uAC74\uC5D0 \uD574\uB2F9\uD558\uB294 \uB85C\uADF8\uAC00 \uC5C6\uC2B5\uB2C8\uB2E4"
          emptyIcon={FileText}
        />
      </main>
    </div>
  );
}
