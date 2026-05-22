'use client';

import { useEffect, useState } from 'react';

interface Member { userId: string; name: string; role: string }

const MANAGEMENT_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'];

/** 클래스 카메라 감지 설정 — master 토글 / 임계(분) / 수신자(매니저+). */
export function CameraDetectionTab({ classId }: { classId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [thresholdMin, setThresholdMin] = useState(5);
  const [recipients, setRecipients] = useState<string[]>([]);
  const [managers, setManagers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    let alive = true;
    async function load() {
      const [cfgRes, memRes] = await Promise.all([
        fetch(`/api/v1/classes/${classId}/camera-alert-config`),
        fetch(`/api/v1/classes/${classId}/members`),
      ]);
      if (!alive) return;
      // config 로드 실패 시 default로 폼을 채우면 저장이 실제 설정을 덮어쓸 위험 → 에러 표시 후 저장 차단.
      if (!cfgRes.ok) { setLoadError(true); setLoading(false); return; }
      const { data } = await cfgRes.json() as { data: { enabled: boolean; thresholdSec: number; recipientUserIds: string[] } };
      setEnabled(data.enabled);
      setThresholdMin(Math.round(data.thresholdSec / 60));
      setRecipients(data.recipientUserIds);
      if (memRes.ok) {
        const { data: members } = await memRes.json() as { data: Member[] };
        setManagers(members.filter((m) => MANAGEMENT_ROLES.includes(m.role)));
      }
      setLoading(false);
    }
    void load();
    return () => { alive = false; };
  }, [classId]);

  async function save() {
    setSaving(true);
    setSavedMsg(false);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/camera-alert-config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, thresholdSec: thresholdMin * 60, recipientUserIds: recipients }),
      });
      if (res.ok) {
        const { data } = await res.json() as { data: { recipientUserIds: string[] } };
        setRecipients(data.recipientUserIds); // 서버 검증 결과 반영
        setSavedMsg(true);
      }
    } finally {
      setSaving(false);
    }
  }

  function toggleRecipient(userId: string) {
    setRecipients((prev) => prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]);
  }

  if (loading) return <div className="p-6 text-sm text-zinc-500">불러오는 중…</div>;
  if (loadError) return <div className="p-6 text-sm text-red-400">설정을 불러오지 못했습니다. 다시 시도해주세요.</div>;

  return (
    <div className="flex flex-col gap-5 p-1">
      <div>
        <h3 className="text-sm font-semibold text-white">카메라 미점등 감지</h3>
        <p className="mt-1 text-xs text-zinc-500">강의 중 일정 시간 이상 카메라를 끈 수강생을 감지해 지정 권한자에게 알리고, 당사자에게 켜기 안내를 표시합니다.</p>
      </div>

      <label className="flex items-center justify-between rounded-lg bg-zinc-800/50 px-4 py-3">
        <span className="text-sm text-zinc-200">기능 활성화</span>
        <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 accent-orange-500" />
      </label>

      <div className={enabled ? '' : 'pointer-events-none opacity-40'}>
        <label className="flex items-center justify-between">
          <span className="text-sm text-zinc-300">임계 시간</span>
          <span className="flex items-center gap-2">
            <input
              type="number" min={1} max={60} value={thresholdMin} disabled={!enabled}
              onChange={(e) => setThresholdMin(Math.max(1, Math.min(60, Number(e.target.value) || 1)))}
              className="w-16 rounded bg-zinc-800 px-2 py-1 text-right text-sm text-zinc-100 ring-1 ring-zinc-700 focus:ring-orange-500 disabled:cursor-not-allowed"
            />
            <span className="text-sm text-zinc-400">분 이상 OFF 시 알림</span>
          </span>
        </label>

        <div className="mt-4">
          <p className="text-sm text-zinc-300">알림 수신자 <span className="text-xs text-zinc-500">(매니저 이상)</span></p>
          <div className="mt-2 flex flex-col gap-1 max-h-48 overflow-y-auto rounded-lg border border-zinc-700 p-1">
            {managers.length === 0 && <p className="px-2 py-3 text-center text-xs text-zinc-500">매니저 이상 멤버가 없습니다.</p>}
            {managers.map((m) => (
              <label key={m.userId} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800">
                <input type="checkbox" checked={recipients.includes(m.userId)} disabled={!enabled} onChange={() => toggleRecipient(m.userId)} className="h-4 w-4 accent-orange-500 disabled:cursor-not-allowed" />
                <span className="truncate">{m.name}</span>
                <span className="ml-auto text-[10px] text-zinc-500">{m.role}</span>
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={saving} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50">
          {saving ? '저장 중…' : '저장'}
        </button>
        {savedMsg && <span className="text-xs text-green-400">저장됨</span>}
      </div>
    </div>
  );
}
