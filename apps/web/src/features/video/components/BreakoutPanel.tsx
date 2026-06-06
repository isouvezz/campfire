'use client';

import { useEffect, useState } from 'react';
import { Users, Hand, Send, X, Plus } from 'lucide-react';
import type { BreakoutRoomState } from '../hooks/useBreakoutRooms';
import {
  BREAKOUT_DURATION_MIN_MAX,
  BREAKOUT_DURATION_MIN_MIN,
  BREAKOUT_ROOM_COUNT_MAX,
  BREAKOUT_ROOM_COUNT_MIN,
  clampNumberInputToRange,
  findHelpRequesterInRoom,
  formatBreakoutTimerDisplay,
} from './_lib';

interface BreakoutPanelProps {
  state: BreakoutRoomState;
  onCreateBreakout: (roomCount: number, mode: 'assigned' | 'self-select', durationMinutes?: number) => void;
  onCloseBreakout: () => void;
  onBroadcast: (message: string) => void;
  onClearHelp: (userId: string) => void;
}

export function BreakoutPanel({ state, onCreateBreakout, onCloseBreakout, onBroadcast, onClearHelp }: BreakoutPanelProps) {
  const [roomCount, setRoomCount] = useState(3);
  const [mode, setMode] = useState<'assigned' | 'self-select'>('self-select');
  const [duration, setDuration] = useState(15);
  const [useTimer, setUseTimer] = useState(true);
  const [broadcastMsg, setBroadcastMsg] = useState('');

  // 세션 미활성 → 생성 UI
  if (!state.isActive) {
    return (
      <div className="flex flex-col gap-4 rounded-lg border border-control bg-surface-panel/50 p-4">
        <h3 className="text-sm font-semibold text-foreground-strong">브레이크아웃 룸</h3>

        <div className="flex items-center gap-3">
          <label className="text-xs text-muted-foreground">룸 수</label>
          <input
            type="number"
            value={roomCount}
            onChange={(e) => setRoomCount(clampNumberInputToRange(e.target.value, BREAKOUT_ROOM_COUNT_MIN, BREAKOUT_ROOM_COUNT_MAX))}
            min={BREAKOUT_ROOM_COUNT_MIN}
            max={BREAKOUT_ROOM_COUNT_MAX}
            className="w-16 rounded bg-input-bg px-2 py-1 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setMode('self-select')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs ${mode === 'self-select' ? 'bg-orange-600 text-white' : 'bg-popover text-muted-foreground hover:bg-hover'}`}
          >
            학생 자유 선택
          </button>
          <button
            onClick={() => setMode('assigned')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs ${mode === 'assigned' ? 'bg-orange-600 text-white' : 'bg-popover text-muted-foreground hover:bg-hover'}`}
          >
            강사 배정
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={useTimer}
              onChange={(e) => setUseTimer(e.target.checked)}
              className="rounded"
            />
            타이머
          </label>
          {useTimer && (
            <div className="flex items-center gap-1">
              <input
                type="number"
                value={duration}
                onChange={(e) => setDuration(clampNumberInputToRange(e.target.value, BREAKOUT_DURATION_MIN_MIN, BREAKOUT_DURATION_MIN_MAX))}
                min={BREAKOUT_DURATION_MIN_MIN}
                max={BREAKOUT_DURATION_MIN_MAX}
                className="w-14 rounded bg-input-bg px-2 py-1 text-sm text-foreground-strong focus:outline-none"
              />
              <span className="text-xs text-subtle-foreground">분</span>
            </div>
          )}
        </div>

        <button
          onClick={() => onCreateBreakout(roomCount, mode, useTimer ? duration : undefined)}
          className="flex items-center justify-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500"
        >
          <Plus size={14} />
          <span>브레이크아웃 시작</span>
        </button>
      </div>
    );
  }

  // 세션 활성 → 관리 UI
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-control bg-surface-panel/50 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground-strong">브레이크아웃 룸 진행 중</h3>
        <button
          onClick={onCloseBreakout}
          className="flex items-center gap-1 rounded bg-red-600/20 px-2 py-1 text-xs text-red-400 hover:bg-red-600/30"
        >
          <X size={12} />
          전체 종료
        </button>
      </div>

      {/* 타이머 */}
      {state.timerEndsAt && (
        <TimerBar endsAt={state.timerEndsAt} />
      )}

      {/* 룸 목록 */}
      <div className="space-y-1.5">
        {state.rooms.map((room) => (
          <div key={room.id} className="flex items-center justify-between rounded bg-popover px-3 py-2">
            <div className="flex items-center gap-2">
              <Users size={12} className="text-subtle-foreground" />
              <span className="text-xs text-hover-foreground">{room.name}</span>
              <span className="text-[10px] text-subtle-foreground">{room.participants.length}명</span>
            </div>
            {findHelpRequesterInRoom(room.participants, state.helpRequests) && (
              <button
                onClick={() => {
                  const helpUid = findHelpRequesterInRoom(room.participants, state.helpRequests);
                  if (helpUid) onClearHelp(helpUid);
                }}
                className="flex items-center gap-1 animate-pulse text-yellow-400"
              >
                <Hand size={12} />
                <span className="text-[10px]">도움 요청</span>
              </button>
            )}
          </div>
        ))}
      </div>

      {/* 전체 공지 */}
      <div className="flex gap-1.5">
        <input
          type="text"
          value={broadcastMsg}
          onChange={(e) => setBroadcastMsg(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && broadcastMsg.trim()) {
              onBroadcast(broadcastMsg.trim());
              setBroadcastMsg('');
            }
          }}
          placeholder="전체 공지..."
          className="flex-1 rounded bg-input-bg px-2 py-1.5 text-xs text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
        />
        <button
          onClick={() => { if (broadcastMsg.trim()) { onBroadcast(broadcastMsg.trim()); setBroadcastMsg(''); } }}
          disabled={!broadcastMsg.trim()}
          className="rounded bg-orange-600 p-1.5 text-white hover:bg-orange-500 disabled:opacity-30"
        >
          <Send size={12} />
        </button>
      </div>
    </div>
  );
}

function TimerBar({ endsAt }: { endsAt: number }) {
  const [remaining, setRemaining] = useState(Math.max(0, endsAt - Date.now()));

  useEffect(() => {
    const interval = setInterval(() => {
      setRemaining(Math.max(0, endsAt - Date.now()));
    }, 1000);
    return () => clearInterval(interval);
  }, [endsAt]);

  const display = formatBreakoutTimerDisplay(remaining);

  return (
    <div className={`rounded px-3 py-1.5 text-center text-xs font-mono ${display.isUrgent ? 'bg-red-600/20 text-red-400' : 'bg-popover text-muted-foreground'}`}>
      남은 시간: {display.label}
    </div>
  );
}
