'use client';

import { ChevronUp, ChevronDown, PhoneOff, Maximize2, Minimize2 } from 'lucide-react';
import { VoiceRoom } from './VoiceRoom';

interface VoicePanelProps {
  token: string;
  serverUrl: string;
  channelName: string;
  isExpanded: boolean;
  isFullscreen: boolean;
  onToggleExpand: () => void;
  onToggleFullscreen: () => void;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
}

export function VoicePanel({ token, serverUrl, channelName, isExpanded, isFullscreen, onToggleExpand, onToggleFullscreen, onLeave, showRecording, classId, audioEnabled, videoEnabled }: VoicePanelProps) {
  // 전체화면 모드 — 메인 영역 전체를 차지
  if (isFullscreen) {
    return (
      <div className="flex h-full flex-col bg-[#232428]">
        {/* 전체화면 헤더 */}
        <div className="flex items-center justify-between border-b border-zinc-700 px-4 py-2">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
            <span className="text-sm font-medium text-green-400">🔊 {channelName}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onToggleFullscreen}
              className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              title="최소화"
            >
              <Minimize2 size={16} />
            </button>
            <button
              onClick={onLeave}
              className="rounded bg-red-600 px-3 py-1 text-sm text-white hover:bg-red-500"
            >
              퇴장
            </button>
          </div>
        </div>
        {/* 전체화면 VoiceRoom */}
        <div className="flex-1">
          <VoiceRoom token={token} serverUrl={serverUrl} onLeave={onLeave} showRecording={showRecording} classId={classId} audioEnabled={audioEnabled} videoEnabled={videoEnabled} />
        </div>
      </div>
    );
  }

  // 하단 패널 모드 (기존)
  return (
    <div className="border-t border-zinc-700 bg-[#232428]">
      <div className="flex items-center justify-between px-3 py-1.5">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
          <span className="text-xs font-medium text-green-400">🔊 {channelName}</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleFullscreen}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="닫기"
            title="전체화면"
          >
            <Maximize2 size={14} />
          </button>
          <button
            onClick={onToggleExpand}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="닫기"
            title={isExpanded ? '접기' : '펼치기'}
          >
            {isExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          <button
            onClick={onLeave}
            className="rounded bg-red-600 p-1 text-white hover:bg-red-500 hover:scale-110 transition-all"
            title="퇴장"
          >
            <PhoneOff size={14} />
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="h-52 md:h-80">
          <VoiceRoom token={token} serverUrl={serverUrl} onLeave={onLeave} showRecording={showRecording} classId={classId} audioEnabled={audioEnabled} videoEnabled={videoEnabled} />
        </div>
      )}
    </div>
  );
}
