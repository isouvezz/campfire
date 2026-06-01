'use client';

import { useEffect, useState } from 'react';
import { Bot, Copy, KeyRound } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

interface Props { classId: string; }

interface BotState { userId: string; name: string; avatarUrl: string | null; hasApiKey: boolean; }

export function BotProfileCard({ classId }: Props) {
  const { toast } = useToast();
  const [bot, setBot] = useState<BotState | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [issuedKey, setIssuedKey] = useState<string | null>(null);
  const [rotating, setRotating] = useState(false);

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
      // 봇 저장 시 봇이 생성되며 API 키도 함께 발급된다(존재 보장).
      setBot({ ...json.data.bot, hasApiKey: true });
      toast('봇 프로필 저장됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function onRotate() {
    if (bot?.hasApiKey && !window.confirm('기존 API 키가 즉시 무효화됩니다. 새 키를 발급할까요?')) return;
    setRotating(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/bot/api-key`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '발급 실패');
      setIssuedKey(json.data.apiKey);
      setBot((prev) => (prev ? { ...prev, hasApiKey: true } : prev));
      toast('API 키가 발급되었습니다. 지금 복사하세요.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '발급 실패', 'error');
    } finally {
      setRotating(false);
    }
  }

  async function onCopy() {
    if (!issuedKey) return;
    try {
      await navigator.clipboard.writeText(issuedKey);
      toast('복사되었습니다', 'success');
    } catch {
      toast('복사 실패 — 수동으로 선택해 복사하세요', 'error');
    }
  }

  return (
    <div className="space-y-3 rounded-lg bg-[#2c2e35] p-3">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-zinc-700 text-zinc-300">
          {bot?.avatarUrl
            ? <img src={bot.avatarUrl} alt={bot.name} className="h-full w-full object-cover" />
            : <Bot size={20} />}
        </div>
        <div className="flex-1 min-w-0 space-y-1">
          <label className="block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">봇 이름</label>
          <input
            type="text"
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 출석봇"
            className="w-full rounded-lg bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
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

      <div className="border-t border-zinc-700/50 pt-3">
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            <KeyRound size={12} /> API 키
          </label>
          <button
            onClick={onRotate}
            disabled={rotating}
            className="rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600 disabled:opacity-50"
          >
            {rotating ? '발급 중…' : bot?.hasApiKey ? '재발급' : '발급'}
          </button>
        </div>

        {issuedKey ? (
          <div className="mt-2 space-y-1">
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={issuedKey}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full rounded bg-zinc-900 px-2 py-1.5 font-mono text-xs text-emerald-300"
              />
              <button onClick={onCopy} className="flex shrink-0 items-center gap-1 rounded-md bg-zinc-700 px-2 py-1.5 text-xs text-white hover:bg-zinc-600">
                <Copy size={12} /> 복사
              </button>
            </div>
            <p className="text-[11px] text-amber-400">이 키는 다시 표시되지 않습니다. 지금 복사해 안전한 곳에 보관하세요.</p>
          </div>
        ) : (
          <p className="mt-2 text-[11px] text-zinc-500">
            {bot?.hasApiKey
              ? '발급됨 (•••• 보안상 값은 표시되지 않음). 값을 다시 확인하려면 재발급하세요.'
              : '아직 발급되지 않았습니다.'}
            {' '}외부 봇 웹훅(<span className="font-mono">/api/v1/bot/send</span>)의 <span className="font-mono">x-api-key</span>로 사용합니다.
          </p>
        )}
      </div>
    </div>
  );
}
