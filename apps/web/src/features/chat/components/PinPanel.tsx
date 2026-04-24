'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pin, X } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';

interface PinnedMessage {
  id: string;
  userName: string;
  content: string;
  createdAt: string;
  pinnedAt: string;
}

interface PinPanelProps {
  channelId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function PinPanel({ channelId, isOpen, onClose }: PinPanelProps) {
  const [pins, setPins] = useState<PinnedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const fetchPins = useCallback(async () => {
    setIsLoading(true);
    const res = await fetch(`/api/v1/channels/${channelId}/pins`);
    if (res.ok) {
      const json = await res.json() as { data: PinnedMessage[] };
      setPins(json.data);
    }
    setIsLoading(false);
  }, [channelId]);

  useEffect(() => {
    if (isOpen) fetchPins();
  }, [isOpen, fetchPins]);

  // 소켓으로 핀 변경 수신 → 자동 갱신
  useEffect(() => {
    if (!isOpen) return;
    function handlePinChanged(e: Event) {
      const detail = (e as CustomEvent).detail as { channelId: string };
      if (detail.channelId === channelId) {
        fetchPins();
      }
    }
    window.addEventListener('pin-changed', handlePinChanged);
    return () => window.removeEventListener('pin-changed', handlePinChanged);
  }, [isOpen, channelId, fetchPins]);

  if (!isOpen) return null;

  return (
    <div className="flex h-full w-full flex-col border-l border-[#202225] bg-[#2c2e35] md:w-80">
      <div className="flex items-center justify-between border-b border-[#202225] px-4 py-2">
        <div className="flex items-center gap-1.5 text-sm font-medium text-white">
          <Pin size={14} />
          <span>고정된 메시지</span>
          <span className="text-zinc-500">({pins.length})</span>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="핀 패널 닫기">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <div className="py-8 text-center text-sm text-zinc-500">로딩 중...</div>
        )}
        {!isLoading && pins.length === 0 && (
          <div className="py-8 text-center text-sm text-zinc-500">고정된 메시지가 없습니다</div>
        )}
        {pins.map((pin) => (
          <div key={pin.id} className="border-b border-[#202225]/50 px-4 py-3 hover:bg-zinc-800/30">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-medium text-orange-400">{pin.userName}</span>
              <span className="text-[10px] text-zinc-600">
                {new Date(pin.createdAt).toLocaleDateString('ko-KR')}
              </span>
            </div>
            <div className="mt-1">
              <MarkdownContent content={pin.content} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
