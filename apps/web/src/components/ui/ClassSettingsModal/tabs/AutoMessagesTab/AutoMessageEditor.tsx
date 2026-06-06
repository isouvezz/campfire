'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { AutoMessageDto, ChannelDto } from '@campfire/shared';
import { ChatInput, type ChatInputHandle } from '@/features/chat/components/ChatInput';
import { useToast } from '@/components/ui/Toast';
import { toCron, fromCron, formatSchedule, type ScheduleValue } from './_lib';
import { ScheduleInput } from './ScheduleInput';

interface Props {
  classId: string;
  existing?: AutoMessageDto | null;
  onClose: () => void;
  onSave: (body: { channelId: string; cron: string; content: string; enabled: boolean }) => Promise<void>;
}

const DEFAULT_SCHEDULE: ScheduleValue = { freq: 'daily', days: [], hour: 9, minute: 0 };

export function AutoMessageEditor({ classId, existing, onClose, onSave }: Props) {
  const { toast } = useToast();
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [channelId, setChannelId] = useState(existing?.channelId ?? '');
  const [schedule, setSchedule] = useState<ScheduleValue>(
    existing ? fromCron(existing.cron) ?? DEFAULT_SCHEDULE : DEFAULT_SCHEDULE,
  );
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const isNew = useRef(!existing);

  const chatRef = useRef<ChatInputHandle>(null);

  useEffect(() => {
    fetch(`/api/v1/classes/${classId}/channels`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        const list = (j?.data ?? []).filter((ch: ChannelDto) => (ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT') && !ch.isPrivate);
        setChannels(list);
        if (isNew.current && list.length > 0) setChannelId((prev) => prev || list[0].id);
      })
      .catch(() => {});
  }, [classId]);

  const cron = useMemo(() => toCron(schedule), [schedule]);
  const previewLabel = useMemo(() => formatSchedule(schedule), [schedule]);

  async function handleSubmit() {
    if (!channelId) {
      toast('채널을 선택하세요', 'error');
      return;
    }
    if (schedule.freq === 'weekly' && schedule.days.length === 0) {
      toast('요일을 선택하세요', 'error');
      return;
    }
    const content = (chatRef.current?.getContent?.().content ?? '').trim();
    if (!content) {
      toast('메시지 내용을 입력하세요', 'error');
      return;
    }
    if (content.length > 2000) {
      toast('메시지는 2000자 이하', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({ channelId, cron, content, enabled });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div className="flex h-[640px] max-h-[90vh] w-[680px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}>
        <header className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h3 className="text-base font-semibold text-foreground-strong">{existing ? '자동 메시지 편집' : '자동 메시지 추가'}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
            <X size={18} />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <label className="flex items-center gap-2 text-sm text-hover-foreground">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 rounded border-control-strong bg-surface-panel text-orange-500 focus:ring-1 focus:ring-orange-500" />
            활성화
          </label>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">채널</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full rounded-lg bg-surface-panel px-3 py-2 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
            >
              <option value="" disabled>채널을 선택하세요</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.type === 'ANNOUNCEMENT' ? '📢' : '#'} {ch.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">스케줄</label>
            <ScheduleInput value={schedule} onChange={setSchedule} />
            <p className="mt-2 text-xs text-subtle-foreground">→ {previewLabel} 발송</p>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">메시지</label>
            <div className="rounded-lg bg-surface-panel [&_.ProseMirror]:min-h-[120px] [&_.ProseMirror]:px-3 [&_.ProseMirror]:py-2">
              <ChatInput
                ref={chatRef}
                composeMode
                classId={classId}
                channelName={null}
                initialContent={existing?.content ?? undefined}
                placeholder="자동 발송할 메시지를 작성하세요…"
                onSend={async () => {}}
              />
            </div>
          </div>
        </main>

        <footer className="flex justify-end gap-2 border-t border-border-strong px-5 py-3">
          <button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-muted-foreground hover:text-foreground-strong">취소</button>
          <button onClick={handleSubmit} disabled={saving} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50">
            {saving ? '저장 중…' : '저장'}
          </button>
        </footer>
      </div>
    </div>
  );
}
