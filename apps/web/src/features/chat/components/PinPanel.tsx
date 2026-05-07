'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pin } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { RightSidebarShell } from './RightSidebarShell';
import { useToast } from '@/components/ui/Toast';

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
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
}

export function PinPanel({ channelId, isOpen, onClose, onUserMentionClick, onGroupMentionClick }: PinPanelProps) {
  const [pins, setPins] = useState<PinnedMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { toast } = useToast();

  const fetchPins = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/pins`);
      if (res.ok) {
        const json = await res.json() as { data: PinnedMessage[] };
        setPins(json.data);
      } else {
        toast('고정 메시지를 불러오지 못했습니다', 'error');
      }
    } catch {
      toast('네트워크 오류로 고정 메시지를 불러오지 못했습니다', 'error');
    }
    setIsLoading(false);
  }, [channelId, toast]);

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
    <RightSidebarShell
      icon={<Pin size={14} />}
      title="고정된 메시지"
      count={pins.length}
      onClose={onClose}
      closeLabel="핀 패널 닫기"
    >
        {isLoading && (
          <div className="space-y-0">
            {[1, 2, 3].map((i) => (
              <div key={i} className="animate-pulse border-b border-[#202225]/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-20 rounded bg-zinc-700/50" />
                  <div className="h-2.5 w-12 rounded bg-zinc-800/50" />
                </div>
                <div className="mt-2 h-3 w-full rounded bg-zinc-700/30" />
                <div className="mt-1.5 h-3 w-2/3 rounded bg-zinc-700/20" />
              </div>
            ))}
          </div>
        )}
        {!isLoading && pins.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
            <Pin size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">고정된 메시지가 없습니다</p>
            <p className="mt-1 text-xs text-zinc-600">중요한 메시지를 우클릭하여 고정하세요</p>
          </div>
        )}
        {pins.map((pin) => (
          <div key={pin.id} className="border-b border-[#202225]/50 px-4 py-3 transition-colors duration-150 hover:bg-[#35373c]">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-medium text-orange-400">{pin.userName}</span>
              <span className="text-[10px] text-zinc-600">
                {new Date(pin.createdAt).toLocaleDateString('ko-KR')}
              </span>
            </div>
            <div className="mt-1">
              <MarkdownContent
                content={pin.content}
                onUserMentionClick={onUserMentionClick}
                onGroupMentionClick={onGroupMentionClick}
              />
            </div>
          </div>
        ))}
    </RightSidebarShell>
  );
}
