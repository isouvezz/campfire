'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { MessageSquare } from 'lucide-react';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { MobileBottomSheet } from '@/features/voice/components/MobileBottomSheet';
import { useIsDesktop } from '@/lib/use-media-query';

interface Props {
  classId: string;
  socket: Socket | null;
  /** 클래스 단위 역할 — 메시지의 강사 태그/노란 이름 표시에 사용(ChatPanel.classRole). */
  currentClassRole: string;
}

/**
 * 강의 화면 옆 채팅 도크.
 * - 데스크톱: 우측 고정 패널로 임베드 채팅 상시 노출.
 * - 모바일: 플로팅 버튼 → MobileBottomSheet로 채팅 열기.
 * 채팅 본체는 Task 9의 임베드 모드 ChatPanel(헤더 chrome 숨김)을 재사용한다.
 * currentUser는 ChatPanel이 내부 useSession()으로 채우므로 별도로 넘기지 않는다.
 * ChatPanel은 뷰포트 분기에 따라 단 하나만 마운트된다(소켓 구독 중복 방지).
 */
export function LectureChatDock({ classId, socket, currentClassRole }: Props) {
  const [channelId, setChannelId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const isDesktop = useIsDesktop();

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/v1/classes/${classId}/lecture/chat-channel`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: { channelId?: string } } | null) => {
        if (!cancelled && j?.data?.channelId) setChannelId(j.data.channelId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [classId]);

  if (!channelId) return null;

  const chat = (
    <ChatPanel
      embedded
      channelId={channelId}
      channelName="강의 채팅"
      classId={classId}
      classRole={currentClassRole}
      socket={socket}
    />
  );

  if (isDesktop) {
    return (
      <aside className="flex w-80 shrink-0 flex-col border-l border-border-strong">
        {chat}
      </aside>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setSheetOpen(true)}
        aria-label="강의 채팅 열기"
        className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-orange-600 text-white shadow-lg active:bg-orange-500"
      >
        <MessageSquare size={20} />
      </button>
      <MobileBottomSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="강의 채팅">
        {chat}
      </MobileBottomSheet>
    </>
  );
}
