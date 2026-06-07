'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { DataTable, type Column } from '@/components/DataTable';
import { Breadcrumb } from '@/components/Breadcrumb';
import { ShieldAlert } from 'lucide-react';
import { formatDateKR } from '@/lib/constants';
import {
  REPORT_STATUS_TABS,
  type ReportStatusTab,
  reportReasonLabel,
  reportStatusLabel,
  reportTargetTypeLabel,
  reportContentDisplay,
} from './_lib';

interface ReportItem {
  id: string;
  targetType: 'USER' | 'MESSAGE';
  reason: string;
  note: string | null;
  status: string;
  classId: string;
  className: string | null;
  createdAt: string;
  targetMessageContent: string | null;
  reporter: { id: string; name: string } | null;
  targetUser: { id: string; name: string } | null;
}

export default function ReportsPage() {
  const [tab, setTab] = useState<ReportStatusTab>('PENDING');
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actingId, setActingId] = useState<string | null>(null);

  const load = useCallback(async (status: ReportStatusTab) => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/reports?status=${status}`);
      const json = (await res.json()) as { data?: { reports?: ReportItem[] } };
      setReports(json.data?.reports ?? []);
    } catch {
      setReports([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => { void load(tab); }, [tab, load]);

  const act = useCallback(async (id: string, status: 'RESOLVED' | 'DISMISSED') => {
    if (!window.confirm(status === 'RESOLVED' ? '이 신고를 완료 처리할까요?' : '이 신고를 기각할까요?')) return;
    setActingId(id);
    try {
      const res = await fetch(`/api/v1/admin/reports/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        // 현재 탭(PENDING)에서 처리한 건은 목록에서 제거.
        setReports((prev) => prev.filter((r) => r.id !== id));
      } else {
        alert('처리에 실패했습니다.');
      }
    } finally {
      setActingId(null);
    }
  }, []);

  const columns: Column<ReportItem>[] = [
    { key: 'createdAt', label: '신고일', sortable: true, render: (r) => <span className="text-zinc-400">{formatDateKR(r.createdAt)}</span> },
    { key: 'className', label: '클래스', render: (r) => <span className="text-zinc-300">{r.className ?? '(삭제된 클래스)'}</span> },
    { key: 'reason', label: '사유', render: (r) => <span className="text-zinc-200">{reportReasonLabel(r.reason)}</span> },
    { key: 'targetType', label: '대상', render: (r) => <span className="text-zinc-400">{reportTargetTypeLabel(r.targetType)}</span> },
    { key: 'targetUser', label: '대상 유저', render: (r) => <span className="text-zinc-300">{r.targetUser?.name ?? '(알 수 없음)'}</span> },
    { key: 'reporter', label: '신고자', render: (r) => <span className="text-zinc-400">{r.reporter?.name ?? '(알 수 없음)'}</span> },
    {
      key: 'content', label: '내용/메모', sortable: false,
      render: (r) => (
        <div className="max-w-sm space-y-0.5">
          <div className="truncate text-zinc-300">{reportContentDisplay(r.targetType, r.targetMessageContent)}</div>
          {r.note && <div className="truncate text-[11px] text-zinc-500">메모: {r.note}</div>}
        </div>
      ),
    },
    {
      key: 'actions', label: '처리', sortable: false,
      render: (r) => (
        r.status === 'PENDING' ? (
          <div className="flex gap-1.5">
            <button
              onClick={() => act(r.id, 'RESOLVED')}
              disabled={actingId === r.id}
              className="rounded-md bg-orange-600/15 px-2.5 py-1 text-xs font-medium text-orange-400 hover:bg-orange-600/25 disabled:opacity-50"
            >
              완료
            </button>
            <button
              onClick={() => act(r.id, 'DISMISSED')}
              disabled={actingId === r.id}
              className="rounded-md bg-zinc-700/40 px-2.5 py-1 text-xs font-medium text-zinc-300 hover:bg-zinc-700/60 disabled:opacity-50"
            >
              기각
            </button>
          </div>
        ) : (
          <span className="text-xs text-zinc-500">{reportStatusLabel(r.status)}</span>
        )
      ),
    },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="reports" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '신고함' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">신고함</h1>
          <p className="mt-1 text-sm text-zinc-500">전 클래스 사용자·메시지 신고 처리</p>
        </div>

        <div className="mb-4 flex gap-2">
          {REPORT_STATUS_TABS.map((s) => (
            <button
              key={s}
              onClick={() => setTab(s)}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                tab === s ? 'bg-orange-600/15 font-medium text-orange-400' : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
              }`}
            >
              {reportStatusLabel(s)}
            </button>
          ))}
        </div>

        <DataTable
          columns={columns}
          data={reports}
          isLoading={isLoading}
          emptyMessage="신고가 없습니다"
          emptyDescription="선택한 상태의 신고가 없습니다"
          emptyIcon={ShieldAlert}
        />
      </main>
    </div>
  );
}
