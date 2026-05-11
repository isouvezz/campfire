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

  useEffect(() => {
    async function load() {
      setLoading(true);
      const url = `/admin/api/v1/admin/private-channels${onlyBypassOff ? '?onlyBypassOff=true' : ''}`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        setChannels(json.data);
      }
      setLoading(false);
    }
    load();
  }, [onlyBypassOff]);

  async function forceDelete(channelId: string, name: string) {
    if (!confirm(`정말 채널 "${name}"을(를) 삭제하시겠습니까?`)) return;
    const res = await fetch(`/admin/api/v1/admin/private-channels/${channelId}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((c) => c.id !== channelId));
    } else {
      alert('삭제 실패');
    }
  }

  return (
    <div className="flex h-screen bg-[#313338]">
      <AdminSidebar active="private-channels" />
      <main className="flex-1 overflow-y-auto p-6">
        <h1 className="mb-4 text-2xl font-bold text-white">비밀 채널 audit</h1>
        <label className="mb-4 flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={onlyBypassOff}
            onChange={(e) => setOnlyBypassOff(e.target.checked)}
          />
          관리자 자동 접근 OFF 채널만 보기
        </label>
        {loading ? (
          <div className="text-zinc-400">Loading…</div>
        ) : channels.length === 0 ? (
          <div className="text-zinc-400">비밀 채널이 없습니다.</div>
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
                      onClick={() => forceDelete(c.id, c.name)}
                      className="rounded bg-red-500 px-2 py-1 text-xs text-white hover:bg-red-600"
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
