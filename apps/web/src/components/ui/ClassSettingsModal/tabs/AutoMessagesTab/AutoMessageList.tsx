'use client';

import { useState } from 'react';
import { Bot, Plus, Pencil, Trash2 } from 'lucide-react';
import type { AutoMessageDto } from '@campfire/shared';
import { AUTO_MESSAGE_MAX_PER_CLASS } from '@campfire/shared';
import { useAutoMessages } from '@/hooks/useAutoMessages';
import { useToast } from '@/components/ui/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AutoMessageEditor } from './AutoMessageEditor';
import { fromCron, formatSchedule } from './_lib';

interface Props { classId: string; }

export function AutoMessageList({ classId }: Props) {
  const { data, loading, create, update, remove } = useAutoMessages(classId);
  const { toast } = useToast();
  const [editing, setEditing] = useState<AutoMessageDto | null | 'new'>(null);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  async function handleSave(body: { channelId: string; cron: string; content: string; enabled: boolean }) {
    if (editing === 'new') {
      await create(body);
      toast('자동 메시지가 추가되었습니다', 'success');
    } else if (editing) {
      await update(editing.id, body);
      toast('자동 메시지가 수정되었습니다', 'success');
    }
  }

  async function onToggle(msg: AutoMessageDto) {
    try {
      await update(msg.id, { enabled: !msg.enabled });
      toast(msg.enabled ? '비활성화됨' : '활성화됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '실패', 'error');
    }
  }

  function onDelete(msg: AutoMessageDto) {
    setConfirmState({
      message: `이 자동 메시지를 삭제하시겠습니까? #${msg.channelName} — ${msg.content.slice(0, 40)}`,
      confirmLabel: '삭제',
      onConfirm: async () => {
        setConfirmState(null);
        try {
          await remove(msg.id);
          toast('삭제되었습니다', 'success');
        } catch (e) {
          toast(e instanceof Error ? e.message : '삭제 실패', 'error');
        }
      },
    });
  }

  const canAdd = data.length < AUTO_MESSAGE_MAX_PER_CLASS;

  return (
    <>
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">자동 메시지</h3>
        <button
          onClick={() => setEditing('new')}
          disabled={!canAdd}
          className="inline-flex items-center gap-1 rounded-lg bg-orange-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-orange-500 disabled:opacity-50"
        >
          <Plus size={13} /> 추가
        </button>
      </div>
      {!canAdd && (
        <p className="text-[11px] text-subtle-foreground">최대 {AUTO_MESSAGE_MAX_PER_CLASS}개까지 등록 가능합니다.</p>
      )}

      {loading && <p className="text-sm text-subtle-foreground">로딩…</p>}

      {!loading && data.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-lg bg-surface-panel py-10 text-center">
          <Bot size={28} className="text-faint-foreground" />
          <p className="text-sm text-subtle-foreground">아직 등록된 자동 메시지가 없습니다.</p>
        </div>
      )}

      <ul className="space-y-2">
        {data.map((msg) => {
          const sched = fromCron(msg.cron);
          const schedLabel = sched ? formatSchedule(sched) : msg.cron;
          return (
            <li key={msg.id} className="rounded-lg bg-surface-panel p-3">
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={msg.enabled}
                    onChange={() => void onToggle(msg)}
                    className="h-3.5 w-3.5 rounded border-control-strong bg-modal text-orange-500 focus:ring-1 focus:ring-orange-500"
                  />
                  활성
                </label>
                <span className="text-xs font-medium text-foreground-bright">#{msg.channelName}</span>
                <span className="text-[11px] text-subtle-foreground">·</span>
                <span className="text-[11px] text-muted-foreground">{schedLabel}</span>
                <div className="ml-auto flex gap-1">
                  <button onClick={() => setEditing(msg)} title="편집" className="rounded p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong"><Pencil size={13} /></button>
                  <button onClick={() => onDelete(msg)} title="삭제" className="rounded p-1.5 text-muted-foreground hover:bg-red-600/20 hover:text-red-600 dark:hover:text-red-400"><Trash2 size={13} /></button>
                </div>
              </div>
              <p className="mt-2 line-clamp-2 text-xs text-hover-foreground">{msg.content}</p>
              {msg.nextRunAt && (
                <p className="mt-1.5 text-[10px] text-faint-foreground">다음 발송: {new Date(msg.nextRunAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p>
              )}
            </li>
          );
        })}
      </ul>

      {editing !== null && (
        <AutoMessageEditor
          classId={classId}
          existing={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}
    </div>
    {confirmState && (
      <ConfirmDialog
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    )}
    </>
  );
}
