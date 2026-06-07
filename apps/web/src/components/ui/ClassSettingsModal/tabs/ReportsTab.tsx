'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface Props {
  classId: string;
}

interface ReportItem {
  id: string;
  targetType: 'USER' | 'MESSAGE';
  targetMessageId: string | null;
  targetMessageContent?: string | null;
  reason: string;
  note: string | null;
  createdAt: string;
  reporter: { id: string; name: string };
  targetUser: { id: string; name: string };
}

const REASON_LABELS: Record<string, string> = {
  SPAM: '스팸',
  HARASSMENT: '괴롭힘',
  INAPPROPRIATE: '부적절한 콘텐츠',
  OTHER: '기타',
};

type State = ReportItem[] | 'loading' | 'error';

export function ReportsTab({ classId }: Props) {
  const { toast } = useToast();
  const [state, setState] = useState<State>('loading');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const res = await fetch(`/api/v1/reports?classId=${classId}&status=PENDING`);
      if (!res.ok) {
        setState('error');
        return;
      }
      const json = (await res.json()) as { data: { reports: ReportItem[] } };
      setState(json.data.reports);
    } catch {
      setState('error');
    }
  }, [classId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(id: string, status: 'RESOLVED' | 'DISMISSED') {
    if (busyId) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/v1/reports/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        toast('처리에 실패했습니다', 'error');
        return;
      }
      // 낙관적 제거
      setState((prev) => (Array.isArray(prev) ? prev.filter((r) => r.id !== id) : prev));
      toast(status === 'RESOLVED' ? '처리 완료했습니다' : '기각했습니다', 'success');
    } catch {
      toast('네트워크 오류', 'error');
    } finally {
      setBusyId(null);
    }
  }

  // 모더레이터 조치: 메시지 삭제 또는 사용자 강퇴 후 신고를 처리완료(RESOLVED)로 표시.
  function actAndResolve(report: ReportItem, action: 'deleteMessage' | 'kick') {
    if (busyId) return;
    if (action === 'deleteMessage' && !report.targetMessageId) return;
    const confirmMsg =
      action === 'deleteMessage' ? '신고된 메시지를 삭제하시겠습니까?' : `${report.targetUser.name} 님을 클래스에서 강퇴하시겠습니까?`;
    setConfirmState({
      message: confirmMsg,
      confirmLabel: action === 'deleteMessage' ? '삭제' : '강퇴',
      onConfirm: async () => {
        setConfirmState(null);
        setBusyId(report.id);
        try {
          const actionRes =
            action === 'deleteMessage'
              ? await fetch(`/api/v1/messages/${report.targetMessageId}`, { method: 'DELETE' })
              : await fetch(`/api/v1/classes/${classId}/members`, {
                  method: 'DELETE',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ userId: report.targetUser.id }),
                });
          if (!actionRes.ok) {
            toast(action === 'deleteMessage' ? '메시지 삭제에 실패했습니다' : '강퇴에 실패했습니다', 'error');
            return;
          }
          // 조치 후 신고 처리완료
          await fetch(`/api/v1/reports/${report.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'RESOLVED', resolutionNote: action === 'deleteMessage' ? '메시지 삭제' : '사용자 강퇴' }),
          });
          setState((prev) => (Array.isArray(prev) ? prev.filter((r) => r.id !== report.id) : prev));
          toast(action === 'deleteMessage' ? '메시지를 삭제하고 처리했습니다' : '강퇴하고 처리했습니다', 'success');
        } catch {
          toast('네트워크 오류', 'error');
        } finally {
          setBusyId(null);
        }
      },
    });
  }

  if (state === 'loading') {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground">
        <Loader2 className="animate-spin" size={20} />
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <p className="text-sm text-muted-foreground">신고 목록을 불러오지 못했습니다.</p>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded bg-control px-3 py-1 text-xs text-hover-foreground hover:bg-control-strong"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (state.length === 0) {
    return <p className="py-12 text-center text-sm text-subtle-foreground">대기 중인 신고가 없습니다.</p>;
  }

  return (
    <>
    {confirmState && (
      <ConfirmDialog
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    )}
    <div className="space-y-3">
      {state.map((r) => (
        <div key={r.id} className="rounded-lg border border-border-strong bg-surface-panel p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="text-sm text-foreground-strong">
                {r.targetType === 'USER' ? (
                  <span>사용자 신고 — <span className="font-medium">{r.targetUser.name}</span></span>
                ) : (
                  <span>메시지 신고 — <span className="font-medium">{r.targetUser.name}</span></span>
                )}
              </div>
              {r.targetType === 'MESSAGE' && (
                <div className="truncate rounded bg-background px-2 py-1 text-xs text-hover-foreground">
                  {r.targetMessageContent == null
                    ? '(삭제된 메시지)'
                    : r.targetMessageContent.length > 140
                      ? `${r.targetMessageContent.slice(0, 140)}…`
                      : r.targetMessageContent}
                </div>
              )}
              <div className="text-xs text-muted-foreground">
                사유: {REASON_LABELS[r.reason] ?? r.reason}
              </div>
              {r.note && <div className="text-xs text-hover-foreground">{r.note}</div>}
              <div className="text-[11px] text-subtle-foreground">
                신고자: {r.reporter.name} · {new Date(r.createdAt).toLocaleString('ko-KR')}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
              {r.targetType === 'MESSAGE' && r.targetMessageId && r.targetMessageContent != null && (
                <button
                  type="button"
                  disabled={busyId === r.id}
                  onClick={() => void actAndResolve(r, 'deleteMessage')}
                  className="rounded bg-red-100 px-2.5 py-1 text-xs text-red-700 hover:bg-red-200 dark:bg-red-900/60 dark:text-red-200 dark:hover:bg-red-800 disabled:opacity-50"
                >
                  메시지 삭제
                </button>
              )}
              <button
                type="button"
                disabled={busyId === r.id}
                onClick={() => void actAndResolve(r, 'kick')}
                className="rounded bg-red-700 px-2.5 py-1 text-xs text-white hover:bg-red-600 disabled:opacity-50"
              >
                강퇴
              </button>
              <button
                type="button"
                disabled={busyId === r.id}
                onClick={() => void resolve(r.id, 'RESOLVED')}
                className="rounded bg-orange-600 px-2.5 py-1 text-xs text-white hover:bg-orange-500 disabled:opacity-50"
              >
                처리완료
              </button>
              <button
                type="button"
                disabled={busyId === r.id}
                onClick={() => void resolve(r.id, 'DISMISSED')}
                className="rounded bg-control px-2.5 py-1 text-xs text-hover-foreground hover:bg-control-strong disabled:opacity-50"
              >
                기각
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
    </>
  );
}
