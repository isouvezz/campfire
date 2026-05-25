'use client';

import { useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';

interface PrivateChannel {
  id: string;
  name: string;
  classId: string;
  className: string;
  allowManagerBypass: boolean;
  memberCount: number;
  groupCount: number;
  createdAt: string;
}

export default function PrivateChannelsAuditPage() {
  const [channels, setChannels] = useState<PrivateChannel[]>([]);
  const [onlyBypassOff, setOnlyBypassOff] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      setLoadError(null);
      const url = `/admin/api/v1/admin/private-channels${onlyBypassOff ? '?onlyBypassOff=true' : ''}`;
      try {
        const res = await fetch(url);
        if (res.ok) {
          const json = await res.json();
          setChannels(json.data);
        } else {
          setLoadError(`비밀 채널 목록을 불러오지 못했습니다 (HTTP ${res.status})`);
        }
      } catch {
        setLoadError('네트워크 오류로 비밀 채널 목록을 불러오지 못했습니다');
      }
      setLoading(false);
    }
    load();
  }, [onlyBypassOff]);

  async function forceDelete(c: PrivateChannel) {
    // 영향 범위(클래스, 사용자/그룹 수)를 모두 표시한 두 단계 confirm — 오삭제 방지.
    const totalAffected = c.memberCount + c.groupCount;
    const msg = `채널 "${c.name}" 삭제\n클래스: ${c.className}\n자동 우회: ${c.allowManagerBypass ? 'ON' : 'OFF'}\n영향: 사용자 ${c.memberCount}명 + 그룹 ${c.groupCount}개 (총 ${totalAffected})\n\n계속하시겠습니까? 메시지 전부 함께 삭제됩니다.`;
    if (!confirm(msg)) return;
    setDeletingId(c.id);
    const res = await fetch(`/admin/api/v1/admin/private-channels/${c.id}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((x) => x.id !== c.id));
    } else {
      alert('삭제 실패');
    }
    setDeletingId(null);
  }

  return (
    <div className="flex h-screen bg-[#313338]">
      <AdminSidebar active="private-channels" />
      <main className="flex-1 overflow-y-auto p-6">
        <h1 className="mb-2 text-2xl font-bold text-white">비밀 채널 audit</h1>
        <p className="mb-4 text-[12px] text-zinc-500">
          강제 삭제 기록은 <code className="rounded bg-zinc-800 px-1 py-0.5">/audit</code> 페이지 또는 Grafana Explore (Loki audit_log)에서 확인.
        </p>
        {loadError && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-red-700/50 bg-red-950/40 px-4 py-3 text-sm text-red-300">
            {loadError}
          </div>
        )}
        <label className="mb-4 flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={onlyBypassOff}
            onChange={(e) => setOnlyBypassOff(e.target.checked)}
          />
          관리자 자동 접근 OFF 채널만 보기
        </label>
        {loading ? (
          <div className="flex items-center gap-2 text-zinc-400">
            <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" strokeOpacity="0.25" />
              <path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            불러오는 중...
          </div>
        ) : channels.length === 0 ? (
          <div className="text-zinc-400">
            {onlyBypassOff ? '관리자 자동 접근 OFF인 채널이 없습니다.' : '비밀 채널이 없습니다.'}
          </div>
        ) : (
          <table className="w-full text-sm text-zinc-200">
            <thead className="border-b border-zinc-700 text-left text-zinc-500">
              <tr>
                <th className="py-2">채널명</th>
                <th>클래스</th>
                <th>우회</th>
                <th>사용자</th>
                <th>그룹</th>
                <th>생성일</th>
                <th>액션</th>
              </tr>
            </thead>
            <tbody>
              {channels.map((c) => (
                <tr key={c.id} className="border-b border-zinc-800">
                  <td className="py-2">#{c.name}</td>
                  <td>{c.className}</td>
                  <td>
                    <span className={c.allowManagerBypass ? 'text-green-400' : 'text-red-400'}>
                      {c.allowManagerBypass ? 'ON' : 'OFF'}
                    </span>
                  </td>
                  <td>{c.memberCount}</td>
                  <td>{c.groupCount}</td>
                  <td>{new Date(c.createdAt).toLocaleDateString('ko-KR')}</td>
                  <td>
                    <button
                      onClick={() => forceDelete(c)}
                      disabled={deletingId === c.id}
                      className="rounded bg-red-500 px-2 py-1 text-xs text-white hover:bg-red-600 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      강제 삭제
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </main>
    </div>
  );
}
