'use client';

import { useEffect, useState, useCallback } from 'react';
import { Hash, Megaphone } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface ChannelRow {
  id: string;
  name: string;
  type: string;
}

export function AnnouncementChannelsTab({ classId }: { classId: string }) {
  const { toast } = useToast();
  const [channels, setChannels] = useState<ChannelRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/channels`);
      const json = await res.json();
      setChannels((json.data ?? []).filter((c: ChannelRow) => c.type === 'TEXT' || c.type === 'ANNOUNCEMENT'));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  async function toggle(ch: ChannelRow) {
    const newType = ch.type === 'TEXT' ? 'ANNOUNCEMENT' : 'TEXT';
    const message =
      newType === 'ANNOUNCEMENT'
        ? `"${ch.name}" 채널을 공지로 전환하면 학생은 메시지를 작성할 수 없습니다.\n기존 메시지는 모두 보존됩니다. 진행할까요?`
        : `"${ch.name}" 채널을 일반으로 전환하면 모든 멤버가 메시지를 작성할 수 있게 됩니다.\n진행할까요?`;
    if (!confirm(message)) return;

    setPendingId(ch.id);
    try {
      const res = await fetch(`/api/v1/channels/${ch.id}/type`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: newType }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '전환 실패', 'error');
        return;
      }
      toast(
        newType === 'ANNOUNCEMENT' ? `"${ch.name}" 공지 채널로 전환됨` : `"${ch.name}" 일반 채널로 전환됨`,
        'success',
      );
      void reload();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-400">공지 채널은 강사·매니저만 메시지를 작성할 수 있습니다.</p>

      {loading && <div className="py-6 text-center text-sm text-zinc-500">로딩…</div>}

      {!loading && loadError && (
        <div className="py-6 text-center text-sm text-red-400">채널 목록을 불러오지 못했습니다.</div>
      )}

      {!loading && !loadError && (
        <ul className="divide-y divide-[#202225] overflow-hidden rounded-lg bg-[#2c2e35]">
          {channels.length === 0 && (
            <li className="px-4 py-8 text-center text-sm text-zinc-500">전환 가능한 채널 없음</li>
          )}
          {channels.map((ch) => {
            const isAnnouncement = ch.type === 'ANNOUNCEMENT';
            const pending = pendingId === ch.id;
            return (
              <li key={ch.id} className="flex items-center gap-3 px-4 py-3">
                {isAnnouncement ? (
                  <Megaphone size={16} className="shrink-0 text-orange-400" />
                ) : (
                  <Hash size={16} className="shrink-0 text-zinc-500" />
                )}
                <span className="flex-1 truncate text-sm text-zinc-100">{ch.name}</span>
                <span
                  className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${
                    isAnnouncement ? 'bg-orange-500/15 text-orange-300' : 'bg-zinc-700/60 text-zinc-400'
                  }`}
                >
                  {isAnnouncement ? '공지' : '일반'}
                </span>
                <button
                  onClick={() => toggle(ch)}
                  disabled={pending}
                  className="shrink-0 rounded-md bg-zinc-700/70 px-2.5 py-1 text-[11px] text-zinc-100 transition-colors hover:bg-zinc-600 disabled:opacity-50"
                >
                  {pending ? '변경 중…' : isAnnouncement ? '일반으로' : '공지로'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
