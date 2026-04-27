'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Breadcrumb } from '@/components/Breadcrumb';
import { Megaphone, Send, CheckSquare, Square } from 'lucide-react';
import { useToast } from '@/components/Toast';

interface ClassOption {
  id: string;
  name: string;
}

type ChannelTarget = 'announcement' | 'general' | 'all';

export default function BroadcastPage() {
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [selectedClassIds, setSelectedClassIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [channelTarget, setChannelTarget] = useState<ChannelTarget>('announcement');
  const [showConfirm, setShowConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const loadClasses = useCallback(async () => {
    try {
      const res = await fetch('/admin/api/v1/admin/classes');
      if (res.ok) {
        const json = await res.json();
        setClasses((json.data ?? []).map((c: ClassOption) => ({ id: c.id, name: c.name })));
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { loadClasses(); }, [loadClasses]);

  const toggleClass = (id: string) => {
    const next = new Set(selectedClassIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedClassIds(next);
  };

  const toggleAll = () => {
    if (selectedClassIds.size === classes.length) {
      setSelectedClassIds(new Set());
    } else {
      setSelectedClassIds(new Set(classes.map((c) => c.id)));
    }
  };

  const { toast } = useToast();

  const handleSend = async () => {
    setSending(true);
    setSent(false);
    try {
      const res = await fetch('/admin/api/v1/admin/broadcast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: message.trim(),
          classIds: Array.from(selectedClassIds),
          channelTarget,
        }),
      });
      if (res.ok) {
        setSent(true);
        toast('공지가 전송되었습니다', 'success');
        setMessage('');
        setSelectedClassIds(new Set());
      } else {
        toast('전송 실패', 'error');
      }
    } catch { toast('전송 실패', 'error'); }
    setSending(false);
    setShowConfirm(false);
    setTimeout(() => setSent(false), 5000);
  };

  const canSend = message.trim().length > 0 && selectedClassIds.size > 0;

  const channelTargetOptions: { key: ChannelTarget; label: string }[] = [
    { key: 'announcement', label: '공지 채널' },
    { key: 'general', label: '일반 채널' },
    { key: 'all', label: '모든 채널' },
  ];

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="broadcast" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '일괄 공지' }]} />
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-white">일괄 공지</h1>
          <p className="mt-1 text-sm text-zinc-500">선택한 클래스에 메시지를 일괄 전송합니다</p>
        </div>

        <div className="max-w-2xl space-y-6">
          {/* Message */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <label className="mb-2 block text-sm font-medium text-white">메시지 내용</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={6}
              placeholder="공지 내용을 입력하세요..."
              className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-zinc-600">{message.length} / 2000</p>
          </div>

          {/* Class Selection */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <div className="mb-3 flex items-center justify-between">
              <label className="text-sm font-medium text-white">대상 클래스 ({selectedClassIds.size}/{classes.length})</label>
              <button onClick={toggleAll} className="text-xs text-orange-400 hover:text-orange-300">
                {selectedClassIds.size === classes.length ? '전체 해제' : '전체 선택'}
              </button>
            </div>
            <div className="max-h-48 space-y-1 overflow-y-auto">
              {classes.map((c) => {
                const checked = selectedClassIds.has(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggleClass(c.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
                      checked ? 'bg-orange-600/10 text-orange-400' : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {checked ? <CheckSquare size={16} /> : <Square size={16} className="text-zinc-600" />}
                    {c.name}
                  </button>
                );
              })}
              {classes.length === 0 && <p className="py-4 text-center text-sm text-zinc-600">클래스가 없습니다</p>}
            </div>
          </div>

          {/* Channel Target */}
          <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
            <label className="mb-3 block text-sm font-medium text-white">전송 채널</label>
            <div className="flex gap-2">
              {channelTargetOptions.map((opt) => (
                <button
                  key={opt.key}
                  onClick={() => setChannelTarget(opt.key)}
                  className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors ${
                    channelTarget === opt.key
                      ? 'bg-orange-600 text-white'
                      : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Send */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowConfirm(true)}
              disabled={!canSend}
              className="flex items-center gap-1.5 rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send size={14} />
              공지 전송
            </button>
            {sent && <span className="text-sm text-green-400">전송 완료!</span>}
          </div>
        </div>

        <ConfirmDialog
          isOpen={showConfirm}
          title="공지 전송 확인"
          message={`${selectedClassIds.size}개 클래스의 ${channelTarget === 'all' ? '모든' : channelTarget === 'announcement' ? '공지' : '일반'} 채널에 메시지를 전송합니다.`}
          confirmText={sending ? '전송 중...' : '전송'}
          onConfirm={handleSend}
          onCancel={() => setShowConfirm(false)}
        />
      </main>
    </div>
  );
}
