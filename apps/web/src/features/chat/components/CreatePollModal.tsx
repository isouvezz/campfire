'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Plus, Trash2 } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useToast } from '@/components/ui/Toast';

interface Props { open: boolean; channelId: string; onClose: () => void; }

export function CreatePollModal({ open, channelId, onClose }: Props) {
  const { toast } = useToast();
  const focusTrapRef = useFocusTrap<HTMLDivElement>();
  const firstRef = useRef<HTMLInputElement>(null);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [submitting, setSubmitting] = useState(false);
  useEscClose(onClose);

  useEffect(() => {
    if (open) { setQuestion(''); setOptions(['', '']); requestAnimationFrame(() => firstRef.current?.focus()); }
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  const trimmedOpts = options.map((o) => o.trim()).filter(Boolean);
  const valid = question.trim().length > 0 && trimmedOpts.length >= 2;

  async function submit() {
    if (!valid || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/polls`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim(), options: trimmedOpts }),
      });
      if (!res.ok) { const j = await res.json().catch(() => null); toast(j?.error?.message ?? '투표 생성 실패', 'error'); return; }
      onClose();
    } catch { toast('네트워크 오류', 'error'); }
    finally { setSubmitting(false); }
  }

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="투표 만들기"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto rounded-xl border border-border-strong bg-surface shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">투표 만들기</h2>
          <button onClick={onClose} aria-label="닫기" className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 space-y-4">
          <div>
            <label htmlFor="poll-q" className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">질문</label>
            <input ref={firstRef} id="poll-q" aria-label="질문" value={question} maxLength={300}
              onChange={(e) => setQuestion(e.target.value)}
              className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500" />
          </div>
          <div className="space-y-2">
            {options.map((opt, i) => (
              <div key={i} className="flex items-center gap-2">
                <input aria-label={`옵션 ${i + 1}`} value={opt} maxLength={150}
                  onChange={(e) => setOptions((p) => p.map((o, j) => (j === i ? e.target.value : o)))}
                  placeholder={`옵션 ${i + 1}`}
                  className="w-full rounded-lg bg-surface-panel px-3 py-2 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500" />
                {options.length > 2 && (
                  <button onClick={() => setOptions((p) => p.filter((_, j) => j !== i))} aria-label={`옵션 ${i + 1} 삭제`} className="shrink-0 rounded p-1.5 text-subtle-foreground hover:text-red-600 dark:hover:text-red-400"><Trash2 size={14} /></button>
                )}
              </div>
            ))}
            {options.length < 10 && (
              <button onClick={() => setOptions((p) => [...p, ''])} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground-bright"><Plus size={12} /> 옵션 추가</button>
            )}
          </div>
          <div className="flex justify-end">
            <button onClick={() => void submit()} disabled={!valid || submitting}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
              {submitting ? '만드는 중…' : '투표 만들기'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
