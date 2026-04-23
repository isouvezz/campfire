'use client';

import { VideoRoom } from './VideoRoom';
import { BreakoutPanel } from './BreakoutPanel';
import { BreakoutRoomView } from './BreakoutRoomView';
import { RecordingControl } from './RecordingControl';
import { useBreakoutRooms } from '../hooks/useBreakoutRooms';
import { Video } from 'lucide-react';
import type { Socket } from 'socket.io-client';

interface VideoPanelProps {
  classId: string | null;
  connection: { token: string; livekitUrl: string; roomName: string } | null;
  isConnecting: boolean;
  error: string | null;
  isActiveTab: boolean;
  socket: Socket | null;
  currentUserId: string;
  currentClassRole?: string;
  onConnect: (classId: string) => void;
  onDisconnect: () => void;
  onSwitchToVideoTab: () => void;
}

export function VideoPanel({
  classId, connection, isConnecting, error, isActiveTab, socket,
  currentUserId, currentClassRole, onConnect, onDisconnect, onSwitchToVideoTab,
}: VideoPanelProps) {
  const breakout = useBreakoutRooms(socket, classId, currentUserId);
  const isInstructor = currentClassRole === 'INSTRUCTOR';

  if (!classId) {
    if (!isActiveTab) return null;
    return (
      <div className="flex h-full items-center justify-center text-zinc-500">
        클래스를 선택하세요
      </div>
    );
  }

  // 브레이크아웃 룸에 참여 중인 학생 → BreakoutRoomView
  if (breakout.isActive && breakout.connection && breakout.myRoomId) {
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

  // 브레이크아웃 활성 + self-select 모드 + 학생이 아직 룸 선택 안 함
  if (breakout.isActive && breakout.mode === 'self-select' && !breakout.myRoomId && !isInstructor) {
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
          />
        </div>
        {isActiveTab && isInstructor && (
          <div className="hidden w-72 overflow-y-auto border-l border-zinc-800 bg-zinc-900 p-3 space-y-3 md:block">
            <RecordingControl classId={classId} roomName={connection.roomName} />
            <BreakoutPanel
              state={breakout}
              onCreateBreakout={breakout.createBreakout}
              onCloseBreakout={breakout.closeBreakout}
              onBroadcast={breakout.broadcast}
              onClearHelp={breakout.clearHelp}
            />
          </div>
        )}
      </div>
    );
  }

  // 미연결 — 참여 버튼
  if (!isActiveTab) return null;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Video size={48} className="text-zinc-600" />
      <p className="text-zinc-400">전체 강의실 화상 세션에 참여하시겠습니까?</p>
      <p className="text-xs text-zinc-600">조별 활동은 사이드바의 음성 채널을 이용하세요</p>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        onClick={() => onConnect(classId)}
        disabled={isConnecting}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConnecting ? '연결 중...' : '화상 참여'}
      </button>
    </div>
  );
}
