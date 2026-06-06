'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from '@/components/ui/Toast';

type Reason = 'SPAM' | 'HARASSMENT' | 'INAPPROPRIATE' | 'OTHER';

const REASONS: { value: Reason; label: string }[] = [
  { value: 'SPAM', label: '스팸' },
  { value: 'HARASSMENT', label: '괴롭힘' },
  { value: 'INAPPROPRIATE', label: '부적절한 콘텐츠' },
  { value: 'OTHER', label: '기타' },
];

interface Props {
  open: boolean;
  onClose: () => void;
  targetType: 'USER' | 'MESSAGE';
  targetUserId: string;
  targetMessageId?: string;
  classId: string;
}

export function ReportModal({ open, onClose, targetType, targetUserId, targetMessageId, classId }: Props) {
  const { toast } = useToast();
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  const [reason, setReason] = useState<Reason>('SPAM');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useEscClose(onClose);

  useEffect(() => {
    if (open) {
      setReason('SPAM');
      setNote('');
    }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  async function submit() {
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType, targetUserId, targetMessageId, classId, reason, note: note.trim() || undefined }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '신고 접수 실패', 'error');
        return;
      }
      toast('신고가 접수되었습니다', 'success');
      onClose();
    } catch {
      toast('네트워크 오류', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="신고하기"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-xl border border-border-strong bg-surface shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">{targetType === 'USER' ? '사용자 신고' : '메시지 신고'}</h2>
          <button onClick={onClose} aria-label="닫기" className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">사유</legend>
            {REASONS.map((r) => (
              <label key={r.value} className="flex cursor-pointer items-center gap-2 text-sm text-foreground-bright">
                <input
                  type="radio"
                  name="report-reason"
                  value={r.value}
                  checked={reason === r.value}
                  onChange={() => setReason(r.value)}
                  className="accent-orange-500"
                />
                {r.label}
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor="report-note" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              상세 내용 (선택)
            </label>
            <textarea
              id="report-note"
              value={note}
              maxLength={500}
              rows={3}
              onChange={(e) => setNote(e.target.value)}
              placeholder="추가로 전달할 내용을 입력하세요"
              className="w-full resize-none rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
          </div>
          <div className="flex justify-end">
            <button
              onClick={() => void submit()}
              disabled={submitting}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-foreground-strong hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? '접수 중…' : '신고하기'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
