'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Copy, Trash2, Plus } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface WebhookBot { id: string; userId: string; name: string; avatarUrl: string | null; hasApiKey: boolean; isActive: boolean; }

export function WebhookBotsCard({ classId }: { classId: string }) {
  const { toast } = useToast();
  const [bots, setBots] = useState<WebhookBot[]>([]);
  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);
  const [issued, setIssued] = useState<Record<string, string>>({}); // botId -> 발급된 키(1회 표시)

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/webhook-bots`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled && j?.data?.bots) setBots(j.data.bots); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  async function addBot() {
    if (!newName.trim()) return;
    setAdding(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/webhook-bots`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newName.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '추가 실패');
      setBots((prev) => [...prev, json.data.bot]);
      setIssued((prev) => ({ ...prev, [json.data.bot.id]: json.data.apiKey }));
      setNewName('');
      toast('연동 봇이 추가되었습니다. 키를 지금 복사하세요.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '추가 실패', 'error');
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg bg-surface-panel p-3">
      <div>
        <label className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          <KeyRound size={12} /> 연동 봇 (웹훅)
        </label>
        <p className="mt-1 text-[11px] text-subtle-foreground">
          외부 연동이 <span className="font-mono">/api/v1/bot/send</span>로 메시지를 게시할 때 쓰는 봇입니다. 봇마다 이름·API 키를 따로 둡니다. (자동 메시지 봇과 별개)
        </p>
      </div>

      <div className="space-y-2">
        {bots.map((b) => (
          <WebhookBotRow
            key={b.id}
            classId={classId}
            bot={b}
            issuedKey={issued[b.id]}
            onRotated={(id, key) => { setIssued((p) => ({ ...p, [id]: key })); setBots((p) => p.map((x) => (x.id === id ? { ...x, hasApiKey: true } : x))); }}
            onRenamed={(id, name) => setBots((p) => p.map((x) => (x.id === id ? { ...x, name } : x)))}
            onDeleted={(id) => { setBots((p) => p.filter((x) => x.id !== id)); setIssued((p) => { const n = { ...p }; delete n[id]; return n; }); }}
          />
        ))}
        {bots.length === 0 && <p className="text-[11px] text-faint-foreground">아직 연동 봇이 없습니다.</p>}
      </div>

      <div className="flex items-center gap-2 border-t border-control/50 pt-3">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          maxLength={40}
          placeholder="새 연동 봇 이름 (예: ALEX)"
          className="flex-1 rounded-lg bg-modal px-3 py-2 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <button
          onClick={addBot}
          disabled={adding || !newName.trim()}
          className="flex shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50"
        >
          <Plus size={14} /> {adding ? '추가 중…' : '봇 추가'}
        </button>
      </div>
    </div>
  );
}

function WebhookBotRow({
  classId, bot, issuedKey, onRotated, onRenamed, onDeleted,
}: {
  classId: string;
  bot: WebhookBot;
  issuedKey: string | undefined;
  onRotated: (id: string, key: string) => void;
  onRenamed: (id: string, name: string) => void;
  onDeleted: (id: string) => void;
}) {
  const { toast } = useToast();
  const [name, setName] = useState(bot.name);
  const [savingName, setSavingName] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  async function saveName() {
    if (!name.trim() || name.trim() === bot.name) return;
    setSavingName(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/webhook-bots/${bot.id}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: name.trim() }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '저장 실패');
      onRenamed(bot.id, json.data.bot.name);
      toast('이름 저장됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSavingName(false);
    }
  }

  async function doRotate() {
    setRotating(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/webhook-bots/${bot.id}/api-key`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message ?? '발급 실패');
      onRotated(bot.id, json.data.apiKey);
      toast('키 발급됨. 지금 복사하세요.', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '발급 실패', 'error');
    } finally {
      setRotating(false);
    }
  }

  function rotate() {
    if (!bot.hasApiKey) { void doRotate(); return; }
    setConfirmState({
      message: '기존 키가 즉시 무효화됩니다. 재발급할까요?',
      confirmLabel: '재발급',
      onConfirm: () => { setConfirmState(null); void doRotate(); },
    });
  }

  async function doDel() {
    setDeleting(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/webhook-bots/${bot.id}`, { method: 'DELETE' });
      if (!res.ok) { const j = await res.json().catch(() => null); throw new Error(j?.error?.message ?? '삭제 실패'); }
      onDeleted(bot.id);
      toast('삭제됨', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '삭제 실패', 'error');
      setDeleting(false);
    }
  }

  function del() {
    setConfirmState({
      message: `'${bot.name}' 연동 봇을 삭제할까요? 키가 폐기됩니다.`,
      confirmLabel: '삭제',
      onConfirm: () => { setConfirmState(null); void doDel(); },
    });
  }

  async function copy() {
    if (!issuedKey) return;
    try { await navigator.clipboard.writeText(issuedKey); toast('복사되었습니다', 'success'); }
    catch { toast('복사 실패 — 수동으로 선택해 복사하세요', 'error'); }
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
    <div className="space-y-2 rounded-md bg-hover/50 p-2">
      <div className="flex items-center gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          className="min-w-0 flex-1 rounded bg-modal px-2 py-1 text-sm text-foreground-strong"
        />
        <button onClick={saveName} disabled={savingName || !name.trim() || name.trim() === bot.name} className="shrink-0 rounded px-2 py-1 text-xs text-hover-foreground hover:text-foreground-strong disabled:opacity-40">저장</button>
        <button onClick={rotate} disabled={rotating} className="shrink-0 rounded bg-control px-2 py-1 text-xs text-foreground-strong hover:bg-control-strong disabled:opacity-50">{rotating ? '…' : bot.hasApiKey ? '키 재발급' : '키 발급'}</button>
        <button onClick={del} disabled={deleting} className="shrink-0 rounded px-2 py-1 text-xs text-muted-foreground hover:text-red-600 dark:hover:text-red-300 disabled:opacity-50" aria-label="삭제"><Trash2 size={14} /></button>
      </div>
      {issuedKey ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <input readOnly value={issuedKey} onFocus={(e) => e.currentTarget.select()} className="w-full rounded bg-modal px-2 py-1.5 font-mono text-xs text-emerald-700 dark:text-emerald-300" />
            <button onClick={copy} className="flex shrink-0 items-center gap-1 rounded-md bg-control px-2 py-1.5 text-xs text-foreground-strong hover:bg-control-strong"><Copy size={12} /> 복사</button>
          </div>
          <p className="text-[11px] text-amber-700 dark:text-amber-400">이 키는 다시 표시되지 않습니다. 지금 복사해 보관하세요.</p>
        </div>
      ) : (
        <p className="text-[11px] text-subtle-foreground">{bot.hasApiKey ? '키 발급됨 (보안상 값 미표시)' : '키 미발급'} · <span className="font-mono">x-api-key</span>로 사용</p>
      )}
    </div>
    </>
  );
}
