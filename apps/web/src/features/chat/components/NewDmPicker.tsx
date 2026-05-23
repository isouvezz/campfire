'use client';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';

interface NewDmPickerProps { classId: string; onCreated: (channelId: string, userName: string) => void; onClose: () => void; }
interface UserHit { id: string; name: string; avatarUrl?: string | null; }

export function NewDmPicker({ classId, onCreated, onClose }: NewDmPickerProps) {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<UserHit[]>([]);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(q)}&classId=${classId}`);
      if (!res.ok || cancelled) return;
      const json = await res.json() as { data: UserHit[] };
      if (!cancelled) setHits(json.data.filter((u) => u.id !== currentUserId));
    }, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q, classId, currentUserId]);

  async function startDm(userId: string, userName: string) {
    const res = await fetch('/api/v1/dm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUserId: userId }) });
    if (res.ok) {
      const json = await res.json() as { data: { channelId: string } };
      onCreated(json.data.channelId, userName);
      onClose();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-24" onClick={onClose}>
      <div className="w-80 rounded-lg border border-zinc-700 bg-[#2b2d31] p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름으로 검색…"
          className="mb-2 w-full rounded bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none" />
        <div className="max-h-72 overflow-y-auto">
          {hits.map((u) => (
            <button key={u.id} onClick={() => startDm(u.id, u.name)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-zinc-200 hover:bg-zinc-700">
              {u.name}
            </button>
          ))}
          {hits.length === 0 && <p className="px-2 py-3 text-center text-xs text-zinc-500">검색 결과 없음</p>}
        </div>
      </div>
    </div>
  );
}
