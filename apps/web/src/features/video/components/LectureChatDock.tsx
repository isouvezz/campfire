'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Socket } from 'socket.io-client';
import { Trash2, X } from 'lucide-react';
import { isManagementRole } from '@campfire/shared';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';
import { resolveLectureDockRender } from './_lib';

interface Props {
  classId: string;
  socket: Socket | null;
  /** 클래스 단위 역할 — 메시지의 강사 태그/노란 이름 표시에 사용(ChatPanel.classRole). */
  currentClassRole: string;
  open: boolean;
  onClose: () => void;
  /** 강의 채팅 읽음 처리 — 도크가 열려 보일 때만 ChatPanel에 전달해 unread를 해소(닫혀 있으면 누적 유지). */
  onMarkAsRead?: (channelId: string, messageId: string) => void;
}

/**
 * 강의 화면 옆 채팅 도크.
 * 열림 동안 ChatPanel을 마운트 상태로 두고 open/hidden 클래스로 표시 여부만 전환 →
 * 닫았다 열어도 스크롤 위치·소켓 구독 보존(continuity). 랜딩→입장 전환도 VideoPanel의
 * withChat이 동일 위치에서 렌더해 인스턴스를 유지한다.
 * (단, 강의 탭을 벗어나면 VideoPanel의 isActiveTab 게이팅으로 언마운트됨.)
 * channelId fetch 중에는 컬럼(360px)을 미리 잡아 로딩 표시 — channelId 도착 시 레이아웃 점프 방지.
 */
export function LectureChatDock({ classId, socket, currentClassRole, open, onClose, onMarkAsRead }: Props) {
  const { data: session } = useSession();
  const { toast } = useToast();
  const [channelId, setChannelId] = useState<string | null>(null);
  // 실제 채널명 — 이름 변경 시 사이드바와 동일하게 반영(하드코딩 시 desync). 로딩 중엔 기본값.
  const [channelName, setChannelName] = useState<string>('강의 채팅');
  // 강의 채팅 일괄 삭제 — 확인 다이얼로그 표시 여부 + 삭제 진행 중 플래그.
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  // 한 번이라도 열린 적이 있는가 — ChatPanel을 visible일 때만 첫 마운트하기 위한 sticky 플래그.
  // (open=false=display:none 상태로 미리 마운트하면 초기 하단 스크롤이 top에 고착됨 — resolveLectureDockRender 참고.)
  const [hasOpened, setHasOpened] = useState(open);
  useEffect(() => {
    if (open) setHasOpened(true);
  }, [open]);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/v1/classes/${classId}/lecture/chat-channel`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { data?: { channelId?: string; channelName?: string } } | null) => {
        if (cancelled || !j?.data?.channelId) return;
        setChannelId(j.data.channelId);
        if (j.data.channelName) setChannelName(j.data.channelName);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [classId]);

  // Android 하드웨어 백버튼: 채팅이 열려 있으면 앱 종료 대신 채팅을 먼저 닫는다.
  // (ChatPanel 내부 서브 오버레이(스레드·멘션함 등)는 더 나중에 등록돼 스택 상위에서 먼저 소비됨.)
  // onClose는 매 렌더 새 참조이므로 ref로 안정화 — open 동안 한 번만 등록해 스택 순서 churn 방지.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open || !isNativeMobile()) return;
    return pushBackHandler(() => {
      // md+ 에선 dock이 인라인(오버레이 아님)이라 back을 소비하지 않고 앱 기본 동작에 맡긴다.
      if (window.matchMedia('(min-width: 768px)').matches) return false;
      onCloseRef.current();
      return true;
    });
  }, [open]);

  // 일괄 삭제 노출 권한 — 해당 클래스 매니저 또는 글로벌 ADMIN(강사·보조강사 제외, 서버와 동일).
  const canClearAll = !!channelId && (isManagementRole(currentClassRole) || session?.user?.role === 'ADMIN');

  async function handleClearAll(): Promise<void> {
    if (!channelId) return;
    setClearing(true);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/messages`, { method: 'DELETE' });
      if (res.ok) {
        setConfirmingClear(false);
        toast('강의 채팅을 모두 삭제했어요', 'success');
        // 본인 화면 즉시 반영 — 소켓 broadcast 실패에도 stale로 남지 않도록 로컬 이벤트도 발사.
        // (다른 접속자는 서버의 chat:channel:messages:cleared 소켓 이벤트로 반영됨.)
        window.dispatchEvent(new CustomEvent('campfire:channel-messages-cleared', { detail: { channelId } }));
      } else {
        toast('채팅 삭제에 실패했어요', 'error');
      }
    } catch {
      toast('채팅 삭제에 실패했어요', 'error');
    } finally {
      setClearing(false);
    }
  }

  // 한 번도 열린 적 없고 닫혀 있으면 렌더 비용 0 (열기 전까지 빈 슬롯조차 불필요).
  const dockRender = resolveLectureDockRender(open, hasOpened, channelId !== null);
  if (dockRender === 'none') return null;

  return (
    <>
      {open && (
        <div className="md:hidden fixed inset-0 z-[80] bg-black/50" onClick={onClose} aria-hidden="true" />
      )}
      {/* 하단 safe-area는 ChatInput이 단독 처리 — 래퍼에 pb-[env(safe-area-inset-bottom)]를 또 주면 이중 적용(간격 2배)되므로 제외 */}
      <aside
        className={`flex flex-col bg-surface-panel border-l border-border-strong h-full fixed inset-y-0 right-0 z-[81] w-[85vw] max-w-sm pt-[env(safe-area-inset-top)] md:pt-0 md:relative md:w-[360px] md:shrink-0 md:z-auto md:inset-auto${!open ? ' hidden' : ''}`}
      >
        <header className="flex items-center justify-between border-b border-border-strong px-4 py-3">
          <h3 className="text-sm font-semibold text-foreground-strong">{channelName}</h3>
          <div className="flex items-center gap-1">
            {canClearAll && (
              <button
                type="button"
                onClick={() => setConfirmingClear(true)}
                className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-red-500"
                aria-label="강의 채팅 전체 삭제"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-foreground-strong"
              aria-label="채팅 닫기"
            >
              <X size={16} />
            </button>
          </div>
        </header>
        <div className="flex-1 min-h-0">
          {dockRender === 'panel' && channelId ? (
            <ChatPanel
              embedded
              channelId={channelId}
              channelName={channelName}
              classId={classId}
              classRole={currentClassRole}
              socket={socket}
              // 도크가 열려 보일 때만 읽음 처리 — 닫힌 채(hidden) 마운트 상태에선 unread를 누적 유지.
              onMarkAsRead={open ? onMarkAsRead : undefined}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
              채팅을 불러오는 중…
            </div>
          )}
        </div>
      </aside>
      {confirmingClear && (
        <ConfirmDialog
          message="강의 채팅 메시지를 모두 삭제하시겠습니까? 삭제하면 접속 중인 참가자 화면에서도 모두 사라집니다."
          confirmLabel="모두 삭제"
          loading={clearing}
          onConfirm={handleClearAll}
          onCancel={() => setConfirmingClear(false)}
        />
      )}
    </>
  );
}
