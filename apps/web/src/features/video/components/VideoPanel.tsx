'use client';

import dynamic from 'next/dynamic';

// VideoRoom(LiveKit 본체)은 연결 수립 시에만 렌더 → 동적 로드로 채팅 화면 초기 하이드레이션에서 제외.
const VideoRoom = dynamic(() => import('./VideoRoom').then((m) => ({ default: m.VideoRoom })), {
  ssr: false,
});
import { BreakoutRoomView } from './BreakoutRoomView';
import { LecturePrejoin } from './LecturePrejoin';
import { useBreakoutRooms } from '../hooks/useBreakoutRooms';
import { useLectureStatus } from '../hooks/useLectureStatus';
import { isLectureModerator, isManagementRole } from '@campfire/shared';
import type { Socket } from 'socket.io-client';

interface VideoPanelProps {
  classId: string | null;
  connection: { token: string; livekitUrl: string; roomName: string; recordingEnabled: boolean; mode: 'publisher' | 'viewer'; aiSummaryEnabled: boolean } | null;
  isConnecting: boolean;
  error: string | null;
  isActiveTab: boolean;
  socket: Socket | null;
  currentUserId: string;
  currentClassRole?: string;
  /** 글로벌 ADMIN — 클래스 enrollment 역할과 무관하게 모더레이터 권한 부여(다른 게이트와 일관). */
  isAdmin?: boolean;
  onConnect: (classId: string, mode?: 'auto' | 'publisher' | 'viewer') => void;
  onDisconnect: () => void;
  onSwitchToVideoTab: () => void;
  /** 참가자 패널 DM 보내기 — 채팅과 동일한 DM 이동(AppShell 주입). */
  onNavigateDm?: (targetUserId: string) => void;
}

export function VideoPanel({
  classId, connection, isConnecting, error, isActiveTab, socket,
  currentUserId, currentClassRole, isAdmin = false, onConnect, onDisconnect, onSwitchToVideoTab, onNavigateDm,
}: VideoPanelProps) {
  // 브레이크아웃룸 — 의도적으로 비활성화 (Phase 1).
  // 조별 활동은 사이드바 음성 채널로 대체되어 이 UI는 숨김 처리.
  // 활성화 시: showBreakout = true 로 변경하면 하단 조건부 렌더링이 복구됨.
  // 훅은 소켓 이벤트 구독(breakout:*) 목적으로 유지; Phase 2 재개 시 제거 검토.
  const breakout = useBreakoutRooms(socket, classId, currentUserId);
  const isLectureMod = isAdmin || isLectureModerator(currentClassRole);
  const canViewAttendance = isAdmin || isManagementRole(currentClassRole);
  const { open: lectureOpen } = useLectureStatus(classId);
  const showBreakout = false;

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
    return (
      <div className="flex h-full">
        <div className="flex-1">
          <VideoRoom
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
            lectureMode={connection.mode}
            aiSummaryEnabled={connection.aiSummaryEnabled}
            onSwitchToPublisher={() => onConnect(classId, 'publisher')}
            onNavigateDm={onNavigateDm}
            // STT: 녹화 활성 시 전원(강사·학생) STT 마운트. is_moderator는 강의 모더레이터 역할 기준.
            recordingActive={connection.recordingEnabled}
            isModerator={isLectureMod}
          />
        </div>
        {/* 브레이크아웃은 숨김 */}
      </div>
    );
  }

  // 미연결 — 강의 상태/역할별 분기
  if (!isActiveTab) return null;

  // 모더레이터 + 닫힘 → 강의 열기 화면(AI 체크박스). 열기 성공 후 입장.
  if (isLectureMod && !lectureOpen) {
    return (
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        mode="open"
        onJoin={(opts) => {
          void (async () => {
            try {
              await fetch(`/api/v1/classes/${classId}/lecture/open`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ aiSummaryEnabled: opts?.aiSummaryEnabled ?? true }),
              });
            } catch { /* 열기 실패해도 입장 시도 — 토큰 라우트가 모더레이터는 허용 */ }
            onConnect(classId);
          })();
        }}
      />
    );
  }

  // 비모더레이터 + 닫힘 → 안내만
  if (!isLectureMod && !lectureOpen) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-zinc-400">
        <p className="text-sm">강의가 아직 시작되지 않았습니다</p>
        <p className="text-xs text-zinc-600">모더레이터가 강의를 열면 입장할 수 있습니다.</p>
      </div>
    );
  }

  // 열림 → 일반 prejoin
  return (
    <LecturePrejoin isConnecting={isConnecting} error={error} onJoin={() => onConnect(classId)} />
  );
}
