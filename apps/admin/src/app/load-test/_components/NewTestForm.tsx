'use client';
import { useState, useMemo } from 'react';
import { isCapacityExceeded, type Kind } from '../_lib';

// 숫자 입력에서 leading zero 차단 — type="number"는 React controlled로 normalize되지 않아
// "00123" 같은 표시가 남는 문제를 해결하기 위해 digits만 추출 후 parseInt round-trip.
function parseDigits(v: string): number {
  const cleaned = v.replace(/\D/g, '');
  if (cleaned === '') return 0;
  const n = parseInt(cleaned, 10);
  return Number.isFinite(n) ? n : 0;
}
function displayNum(n: number): string {
  return n > 0 ? String(n) : '';
}

type Bot = { id: string; name: string; capacityMax: number; remainingCapacity: number; online: boolean; enabled: boolean };
type Target = { id: string; name: string };

export function NewTestForm({
  bots, targetsByKind, onSubmit, submitting,
}: {
  bots: Bot[];
  targetsByKind: Record<Kind, Target[]>;
  onSubmit: (input: { botId: string; kind: Kind; targetId: string; publisherCount: number; videoEnabled: boolean; durationMin: number }) => Promise<void>;
  submitting: boolean;
}) {
  const [kind, setKind] = useState<Kind>('CLASSROOM');
  const [targetId, setTargetId] = useState<string>('');
  const [publisherCount, setPublisherCount] = useState<number>(50);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(true);
  const [durationMin, setDurationMin] = useState<number>(10);
  const [botId, setBotId] = useState<string>('');

  const targets = targetsByKind[kind] ?? [];
  const selectedBot = bots.find((b) => b.id === botId);
  const remaining = selectedBot?.remainingCapacity ?? 0;
  const exceeded = !!selectedBot && isCapacityExceeded(publisherCount, remaining);

  const valid = useMemo(() => (
    !!targetId && !!botId && publisherCount > 0 && publisherCount <= 350 && durationMin >= 1 && durationMin <= 120 && !exceeded
  ), [targetId, botId, publisherCount, durationMin, exceeded]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({ botId, kind, targetId, publisherCount, videoEnabled: kind === 'CLASSROOM' ? true : videoEnabled, durationMin });
      }}
      className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-4"
    >
      <h2 className="font-semibold">새 테스트</h2>

      <div className="flex gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="kind" checked={kind === 'CLASSROOM'} onChange={() => { setKind('CLASSROOM'); setTargetId(''); }} />
          강의실
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="kind" checked={kind === 'VOICE'} onChange={() => { setKind('VOICE'); setTargetId(''); }} />
          음성 채널
        </label>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-1">타겟</label>
        <select className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          <option value="">선택…</option>
          {targets.map((t) => (<option key={t.id} value={t.id}>{t.id} — {t.name}</option>))}
        </select>
      </div>

      {kind === 'VOICE' && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={videoEnabled} onChange={(e) => setVideoEnabled(e.target.checked)} />
          카메라 ON (audio + video publish)
        </label>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">인원 수 (1~350)</label>
          <input
            type="text" inputMode="numeric" pattern="[0-9]*"
            value={displayNum(publisherCount)}
            placeholder="50"
            onChange={(e) => setPublisherCount(Math.min(parseDigits(e.target.value), 9999))}
            className={`w-full rounded bg-zinc-950 border px-3 py-2 text-sm font-mono ${exceeded ? 'border-red-500' : 'border-zinc-700'}`}
          />
          {exceeded && selectedBot && (
            <div className="text-xs text-red-400 mt-1">선택한 봇 잔여 cap 부족 (현재 잔여 {remaining}명)</div>
          )}
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">지속 시간 (분, 1~120)</label>
          <input
            type="text" inputMode="numeric" pattern="[0-9]*"
            value={displayNum(durationMin)}
            placeholder="10"
            onChange={(e) => setDurationMin(Math.min(parseDigits(e.target.value), 999))}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm font-mono"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-2">실행 봇</label>
        <div className="space-y-1">
          {bots.map((b) => (
            <label key={b.id} className={`flex items-center justify-between rounded px-3 py-2 text-sm border ${botId === b.id ? 'border-orange-500 bg-orange-500/10' : 'border-zinc-800'} ${!b.online || !b.enabled ? 'opacity-50' : 'cursor-pointer'}`}>
              <span className="flex items-center gap-2">
                <input type="radio" name="bot" checked={botId === b.id} onChange={() => setBotId(b.id)} disabled={!b.online || !b.enabled} />
                {b.name}
              </span>
              <span className="text-xs text-zinc-500 font-mono">잔여 {b.online ? b.remainingCapacity : 0} / {b.capacityMax}</span>
            </label>
          ))}
        </div>
      </div>

      <button
        type="submit" disabled={!valid || submitting}
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-orange-500"
      >
        {submitting ? '시작 중…' : '테스트 시작'}
      </button>
    </form>
  );
}
