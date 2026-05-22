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
  bots, targetsByKind, onSubmit, submitting, loadingBots = false, loadingTargets = false,
}: {
  bots: Bot[];
  targetsByKind: Record<Kind, Target[]>;
  onSubmit: (input: { botId: string; kind: Kind; targetId: string; publisherCount: number; videoEnabled: boolean; durationMin: number }) => Promise<void>;
  submitting: boolean;
  loadingBots?: boolean;
  loadingTargets?: boolean;
}) {
  const [kind, setKind] = useState<Kind>('CLASSROOM');
  const [targetId, setTargetId] = useState<string>('');
  const [publisherCount, setPublisherCount] = useState<number>(50);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(true);
  const [durationMin, setDurationMin] = useState<number>(10);
  const [botId, setBotId] = useState<string>('');

  const targets = targetsByKind[kind] ?? [];
  const selectedBot = bots.find((b) => b.id === botId);
  // offline 봇 선택 시에도 cap 경고 UX 검증 가능하도록 remainingCapacity 그대로 사용 (offline이면 0 → 항상 빨강).
  const remaining = selectedBot?.remainingCapacity ?? 0;
  // 실제 봇 자원 사용량 = publisher + subscriber(= N-1). publisher 1만 입력해도 mesh 부하.
  const subscriberCount = Math.max(0, publisherCount - 1);
  const totalLoad = publisherCount + subscriberCount;
  const exceeded = !!selectedBot && isCapacityExceeded(totalLoad, remaining);
  // online + enabled 봇만 실제 제출 허용
  const botSelectable = !!selectedBot && selectedBot.online && selectedBot.enabled;

  const valid = useMemo(() => (
    !!targetId && botSelectable && publisherCount > 0 && publisherCount <= 350 && durationMin >= 1 && durationMin <= 120 && !exceeded
  ), [targetId, botSelectable, publisherCount, durationMin, exceeded]);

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
        <select className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm disabled:opacity-50" value={targetId} onChange={(e) => setTargetId(e.target.value)} disabled={loadingTargets}>
          <option value="">{loadingTargets ? '타겟 목록 불러오는 중…' : targets.length === 0 ? '(타겟 없음 — seed 필요)' : '선택…'}</option>
          {!loadingTargets && targets.map((t) => (<option key={t.id} value={t.id}>{t.id} — {t.name}</option>))}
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
          <label className="block text-xs text-zinc-400 mb-1">인원 수 (publisher, 1~350)</label>
          <input
            type="text" inputMode="numeric" pattern="[0-9]*"
            value={displayNum(publisherCount)}
            placeholder="50"
            onChange={(e) => setPublisherCount(Math.min(parseDigits(e.target.value), 9999))}
            className={`w-full rounded bg-zinc-950 border px-3 py-2 text-sm font-mono ${exceeded ? 'border-red-500' : 'border-zinc-700'}`}
          />
          {publisherCount > 0 && (
            <div className="text-[11px] text-zinc-500 mt-1">
              {publisherCount}명 강의실 mesh 부하 시뮬레이션
              <span className="text-zinc-600 ml-2">(SFU 부담: {totalLoad} stream forwarding)</span>
            </div>
          )}
          {exceeded && selectedBot && (
            <div className="text-xs text-red-400 mt-1">선택한 봇 자원 부족 — 잔여 {remaining}</div>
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
        {loadingBots ? (
          <div className="space-y-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="rounded border border-zinc-800 px-3 py-2 animate-pulse flex justify-between">
                <div className="h-4 bg-zinc-800 rounded w-32" />
                <div className="h-4 bg-zinc-800 rounded w-20" />
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-1">
            {bots.map((b) => {
              const offline = !b.online || !b.enabled;
              return (
                <label key={b.id} className={`flex items-center justify-between rounded px-3 py-2 text-sm border cursor-pointer ${botId === b.id ? 'border-orange-500 bg-orange-500/10' : 'border-zinc-800'} ${offline ? 'opacity-60' : ''}`}>
                  <span className="flex items-center gap-2">
                    <input type="radio" name="bot" checked={botId === b.id} onChange={() => setBotId(b.id)} />
                    {b.name}
                    {offline && <span className="text-[10px] uppercase text-red-400">offline</span>}
                  </span>
                  <span className="text-xs text-zinc-500 font-mono">잔여 {b.online ? b.remainingCapacity : 0} / {b.capacityMax}</span>
                </label>
              );
            })}
          </div>
        )}
        {!loadingBots && !!selectedBot && !botSelectable && (
          <div className="text-xs text-red-400 mt-2">선택한 봇이 offline 상태 — 실제 실행은 봇이 online이 되어야 가능합니다 (agent 배포 필요).</div>
        )}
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
