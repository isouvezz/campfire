'use client';

import { useState, useEffect } from 'react';
import { VideoRoom } from './VideoRoom';
import { BreakoutRoomView } from './BreakoutRoomView';
import { LecturePrejoin } from './LecturePrejoin';
import { LectureChatDock } from './LectureChatDock';
import { useBreakoutRooms } from '../hooks/useBreakoutRooms';
import { useLectureStatus } from '../hooks/useLectureStatus';
import { isLectureModerator, isManagementRole } from '@campfire/shared';
import { useToast } from '@/components/ui/Toast';
import type { DisconnectReason } from '../hooks/useLiveKit';
import type { ReactNode } from 'react';
import type { Socket } from 'socket.io-client';

interface VideoPanelProps {
  classId: string | null;
  /** pip 모바일 콜바에 표시할 클래스/채널 이름. */
  channelName?: string;
  connection: { token: string; livekitUrl: string; roomName: string; recordingEnabled: boolean; mode: 'publisher' | 'viewer'; aiSummaryEnabled: boolean } | null;
  isConnecting: boolean;
  error: string | null;
  /** 마지막 연결 끊김 사유 — 프리조인 배너용. */
  lastDisconnectReason?: DisconnectReason | null;
  isActiveTab: boolean;
  socket: Socket | null;
  currentUserId: string;
  currentClassRole?: string;
  /** 글로벌 ADMIN — 클래스 enrollment 역할과 무관하게 모더레이터 권한 부여(다른 게이트와 일관). */
  isAdmin?: boolean;
  onConnect: (classId: string, mode?: 'auto' | 'publisher' | 'viewer') => void;
  onDisconnect: (reason?: DisconnectReason) => void;
  onSwitchToVideoTab: () => void;
  /** 참가자 패널 DM 보내기 — 채팅과 동일한 DM 이동(AppShell 주입). */
  onNavigateDm?: (targetUserId: string) => void;
  /** 강의 채팅 읽음 처리 — 도크에서 강의 채팅을 볼 때 unread를 해소(사이드바 노출과 정합). */
  onMarkAsRead?: (channelId: string, messageId: string) => void;
}

export function VideoPanel({
  classId, channelName, connection, isConnecting, error, lastDisconnectReason, isActiveTab, socket,
  currentUserId, currentClassRole, isAdmin = false, onConnect, onDisconnect, onSwitchToVideoTab, onNavigateDm, onMarkAsRead,
}: VideoPanelProps) {
  const { toast } = useToast();
  // 브레이크아웃룸 — 의도적으로 비활성화 (Phase 1).
  // 조별 활동은 사이드바 음성 채널로 대체되어 이 UI는 숨김 처리.
  // 활성화 시: showBreakout = true 로 변경하면 하단 조건부 렌더링이 복구됨.
  // 훅은 소켓 이벤트 구독(breakout:*) 목적으로 유지; Phase 2 재개 시 제거 검토.
  const breakout = useBreakoutRooms(socket, classId, currentUserId);
  const isLectureMod = isAdmin || isLectureModerator(currentClassRole);
  const canViewAttendance = isAdmin || isManagementRole(currentClassRole);
  const { open: lectureOpen } = useLectureStatus(classId);
  const showBreakout = false;

  // 채팅 패널 열림 상태 — 데스크톱은 기본 열림, 모바일은 기본 닫힘.
  const [chatOpen, setChatOpen] = useState(false);
  useEffect(() => {
    if (typeof window !== 'undefined') setChatOpen(window.matchMedia('(min-width: 768px)').matches);
  }, []);

  // 강의 뷰 옆에 강의 채팅 도크를 붙이는 래퍼.
  const withChat = (main: ReactNode) => (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">{main}</div>
      {isActiveTab && classId && (
        <LectureChatDock
          classId={classId}
          socket={socket}
          currentClassRole={currentClassRole ?? ''}
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          onMarkAsRead={onMarkAsRead}
        />
      )}
    </div>
  );

  if (!classId) {
    if (!isActiveTab) return null;
    return (
      <div className="flex h-full items-center justify-center text-zinc-500">
        클래스를 선택하세요
      </div>
    );
  }

  // 브레이크아웃 룸에 참여 중인 학생 → BreakoutRoomView (숨김)
  if (showBreakout && breakout.isActive && breakout.connection && breakout.myRoomId) {
    const myRoom = breakout.rooms.find((r) => r.id === breakout.myRoomId);
    return (
      <BreakoutRoomView
        roomName={myRoom?.name ?? 'Breakout Room'}
        token={breakout.connection.token}
        serverUrl={breakout.connection.livekitUrl}
        broadcastMessage={breakout.broadcastMessage}
        timerEndsAt={breakout.timerEndsAt}
        onLeave={breakout.leaveRoom}
        onRequestHelp={breakout.requestHelp}
      />
    );
  }

  // 브레이크아웃 활성 + self-select 모드 + 학생이 아직 룸 선택 안 함 (숨김)
  if (showBreakout && breakout.isActive && breakout.mode === 'self-select' && !breakout.myRoomId && !isLectureMod) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-8">
        <h2 className="text-lg font-semibold text-white">브레이크아웃 룸에 참여하세요</h2>
        {breakout.broadcastMessage && (
          <div className="w-full max-w-md rounded bg-orange-600/90 px-4 py-2 text-center text-sm text-white">
            {breakout.broadcastMessage}
          </div>
        )}
        <div className="grid w-full max-w-md gap-2">
          {breakout.rooms.map((room) => (
            <button
              key={room.id}
              onClick={() => breakout.joinRoom(room.id)}
              className="flex items-center justify-between rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-3 hover:border-orange-500 hover:bg-zinc-700/50"
            >
              <span className="text-sm font-medium text-white">{room.name}</span>
              <span className="text-xs text-zinc-500">{room.participants.length}명</span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // 연결됨 — 메인 화상룸 + 강사는 브레이크아웃 패널
  if (connection) {
    return withChat(
      <div className="flex h-full">
        <div className="min-w-0 flex-1">
          {/* key=mode: viewer→publisher 전환(카메라 모드로 전환=takeover) 시 VideoRoom을 remount해
              LiveKit 룸을 새 publisher 토큰으로 깨끗이 재연결시킨다. token만 바꾸면 livekit-client
              Room.connect()가 "이미 connected"로 no-op이라 viewer 권한(canPublish:false)이 그대로 남아
              카메라 켜기가 "insufficient permissions"로 실패함. unmount의 room.disconnect()는 완전 async라
              Disconnected 이벤트가 리스너 제거 후 발화 → 스퓨리어스 강의 종료 없음. */}
          <VideoRoom
            key={connection.mode}
            token={connection.token}
            serverUrl={connection.livekitUrl}
            mode={isActiveTab ? 'full' : 'pip'}
            onDisconnect={onDisconnect}
            onToggleMode={onSwitchToVideoTab}
            // 강사이면서 운영 recording.enabled = true일 때만 녹화 UI 노출.
            // 이전: showRecording={isInstructor}로 녹화 비활성 환경에서도 강사가 손들기 패널 등 모더레이션 UI를 봐서 혼동.
            showRecording={isLectureMod && connection.recordingEnabled}
            // 학습자 호출은 녹화 활성화 여부와 무관 — 강의 모더레이터 역할만 게이트.
            canCallAbsent={isLectureMod}
            canViewAttendance={canViewAttendance}
            classId={classId}
            roomName={connection.roomName}
            channelName={channelName}
            lectureMode={connection.mode}
            aiSummaryEnabled={connection.aiSummaryEnabled}
            onSwitchToPublisher={() => onConnect(classId, 'publisher')}
            onNavigateDm={onNavigateDm}
            // STT: 녹화 활성 시 전원(강사·학생) STT 마운트. is_moderator는 강의 모더레이터 역할 기준.
            recordingActive={connection.recordingEnabled}
            isModerator={isLectureMod}
            chatOpen={chatOpen}
            onToggleChat={() => setChatOpen((v) => !v)}
            onCloseChat={() => setChatOpen(false)}
          />
        </div>
        {/* 브레이크아웃은 숨김 */}
      </div>,
    );
  }

  // 미연결 — 강의 상태/역할별 분기
  if (!isActiveTab) return null;

  // 모더레이터 + 닫힘 → 강의 열기 화면(AI 체크박스). 열기 성공 후 입장.
  if (isLectureMod && !lectureOpen) {
    return withChat(
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        mode="open"
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        onJoin={(opts) => {
          void (async () => {
            try {
              const res = await fetch(`/api/v1/classes/${classId}/lecture/open`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ aiSummaryEnabled: opts?.aiSummaryEnabled ?? true }),
              });
              if (!res.ok) {
                toast('강의 열기에 실패했습니다. 다시 시도해주세요.', 'error');
                return;
              }
            } catch {
              toast('강의 열기에 실패했습니다. 다시 시도해주세요.', 'error');
              return;
            }
            onConnect(classId);
          })();
        }}
      />,
    );
  }

  // 비모더레이터 + 닫힘 → 입장 비활성 prejoin 랜딩
  if (!isLectureMod && !lectureOpen) {
    return withChat(
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        canJoin={false}
        disabledReason="모더레이터가 강의를 열면 입장할 수 있습니다."
        lastDisconnectReason={lastDisconnectReason}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        onJoin={() => onConnect(classId)}
      />,
    );
  }

  // 열림 → 일반 prejoin
  return withChat(
    <LecturePrejoin
      isConnecting={isConnecting}
      error={error}
      lastDisconnectReason={lastDisconnectReason}
      chatOpen={chatOpen}
      onToggleChat={() => setChatOpen((v) => !v)}
      onJoin={() => onConnect(classId)}
    />,
  );
}
