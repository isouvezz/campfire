'use client';

import { useCallback, useEffect, useState } from 'react';
import { Pin } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { RightSidebarShell } from './RightSidebarShell';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';

interface PinnedMessage {
  id: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  content: string;
  createdAt: string;
  pinnedAt: string;
}

interface PinPanelProps {
  channelId: string;
  isOpen: boolean;
  onClose: () => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
  canManage?: boolean;
  onJump?: (messageId: string) => void;
}

export function PinPanel({ channelId, isOpen, onClose, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, canManage = false, onJump }: PinPanelProps) {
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

  const handleUnpin = useCallback(async (messageId: string) => {
    setPins((prev) => prev.filter((p) => p.id !== messageId)); // 낙관적 제거
    try {
      const res = await fetch(`/api/v1/messages/${messageId}/pin`, { method: 'POST' });
      if (!res.ok) { toast('고정 해제에 실패했습니다', 'error'); fetchPins(); return; }
      window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId } }));
    } catch {
      toast('네트워크 오류로 고정 해제에 실패했습니다', 'error');
      fetchPins();
    }
  }, [channelId, toast, fetchPins]);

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
              <div key={i} className="animate-pulse border-b border-border-strong/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="h-6 w-6 rounded-full bg-control/50" />
                  <div className="h-3 w-20 rounded bg-control/50" />
                  <div className="ml-auto h-2.5 w-12 rounded bg-hover/50" />
                </div>
                <div className="mt-2 h-3 w-full rounded bg-control/30" />
                <div className="mt-1.5 h-3 w-2/3 rounded bg-control/20" />
              </div>
            ))}
          </div>
        )}
        {!isLoading && pins.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-subtle-foreground">
            <Pin size={32} className="mb-3 opacity-30" />
            <p className="text-sm font-medium">고정된 메시지가 없습니다</p>
            <p className="mt-1 text-xs text-faint-foreground">메시지에 마우스를 올려 핀 버튼으로 고정하세요</p>
          </div>
        )}
        {pins.map((pin) => (
          <div key={pin.id} className="group/pin relative border-b border-border-strong/50 px-4 py-3 transition-colors duration-150 hover:bg-surface-hover">
            <div
              role="button"
              tabIndex={0}
              onClick={() => { onJump?.(pin.id); onClose(); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJump?.(pin.id); onClose(); } }}
              className="block w-full cursor-pointer text-left"
            >
              <div className="flex items-center gap-2">
                <Avatar userId={pin.userId} name={pin.userName} avatarUrl={pin.userAvatarUrl} size="sm" />
                <span className="truncate text-sm font-medium text-orange-600 dark:text-orange-400">{pin.userName}</span>
                <span className="ml-auto shrink-0 text-[10px] text-faint-foreground">
                  {new Date(pin.createdAt).toLocaleDateString('ko-KR')}
                </span>
              </div>
              <div className="mt-1.5">
                <MarkdownContent
                  content={pin.content}
                  onUserMentionClick={onUserMentionClick}
                  onGroupMentionClick={onGroupMentionClick}
                  onChannelMentionClick={onChannelMentionClick}
                />
              </div>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => handleUnpin(pin.id)}
                aria-label="고정 해제"
                className="absolute right-2 top-2 rounded-md p-1 text-subtle-foreground transition-colors hover:bg-control hover:text-orange-600 dark:hover:text-orange-400 [@media(pointer:fine)]:hidden [@media(pointer:fine)]:group-hover/pin:block"
                title="고정 해제"
              >
                <Pin size={14} />
              </button>
            )}
          </div>
        ))}
    </RightSidebarShell>
  );
}
