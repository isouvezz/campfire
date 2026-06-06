'use client';

import { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface Props { classId: string; }

interface BotState { userId: string; name: string; avatarUrl: string | null; }

export function BotProfileCard({ classId }: Props) {
  const { toast } = useToast();
  const [bot, setBot] = useState<BotState | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/bot`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        if (cancelled) return;
        if (j?.data?.bot) {
          setBot(j.data.bot);
          setName(j.data.bot.name);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  async function onSave() {
    if (!name.trim()) {
      toast('봇 이름을 입력하세요', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/bot`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '저장 실패');
      setBot(json.data.bot);
      toast('봇 프로필 저장됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex items-center gap-3 rounded-lg bg-surface-panel p-3">
      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-control text-hover-foreground">
        {bot?.avatarUrl
          ? <img src={bot.avatarUrl} alt={bot.name} className="h-full w-full object-cover" />
          : <Bot size={20} />}
      </div>
      <div className="flex-1 min-w-0 space-y-1">
        <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">봇 이름</label>
        <input
          type="text"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 출석봇"
          className="w-full rounded-lg bg-modal px-3 py-2 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
      </div>
      <button
        onClick={onSave}
        disabled={saving || !name.trim()}
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
      >
        {saving ? '저장 중…' : '저장'}
      </button>
    </div>
  );
}
