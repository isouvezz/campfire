'use client';

import { useState } from 'react';
import { ChevronUp, ChevronDown, PhoneOff } from 'lucide-react';
import { VoiceRoom } from './VoiceRoom';

interface VoicePanelProps {
  token: string;
  serverUrl: string;
  channelName: string;
  onLeave: () => void;
}

export function VoicePanel({ token, serverUrl, channelName, onLeave }: VoicePanelProps) {
  const [isExpanded, setIsExpanded] = useState(true);

  return (
    <div className="border-t border-zinc-700 bg-zinc-900">
      {/* 헤더 바 — 항상 표시 (디스코드 하단 음성 바와 유사) */}
      <div className="flex items-center justify-between px-3 py-1.5">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
          <span className="text-xs font-medium text-green-400">🔊 {channelName}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setIsExpanded((v) => !v)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            title={isExpanded ? '접기' : '펼치기'}
          >
            {isExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          <button
            onClick={onLeave}
            className="rounded bg-red-600 p-1 text-white hover:bg-red-500"
            title="퇴장"
          >
            <PhoneOff size={14} />
          </button>
        </div>
      </div>

      {/* 비디오 영역 — 펼치면 표시 */}
      {isExpanded && (
        <div className="h-64">
          <VoiceRoom
            token={token}
            serverUrl={serverUrl}
            onLeave={onLeave}
          />
        </div>
      )}
    </div>
  );
}
