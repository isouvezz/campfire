'use client';

import { useEffect, useState } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';
import dynamic from 'next/dynamic';

// VoiceRoom(LiveKit 본체)은 연결 수립 시에만 렌더 → 동적 로드로 일관화.
const VoiceRoom = dynamic(() => import('./VoiceRoom').then((m) => ({ default: m.VoiceRoom })), {
  ssr: false,
});
import { connectionStateLabel } from './_lib';

interface VoicePanelProps {
  token: string;
  serverUrl: string;
  channelName: string;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
}

export function VoicePanel({ token, serverUrl, channelName, isExpanded, onToggleExpand, onLeave, showRecording, classId }: VoicePanelProps) {
  const [connState, setConnState] = useState<string>('connecting');
  useEffect(() => {
    function on(e: Event) { setConnState((e as CustomEvent<{ state: string }>).detail?.state ?? ''); }
    window.addEventListener('voice-connection-state', on);
    return () => window.removeEventListener('voice-connection-state', on);
  }, []);
  const conn = connectionStateLabel(connState);
  const toneColor = conn.tone === 'ok' ? 'bg-green-500' : conn.tone === 'warn' ? 'bg-yellow-500' : conn.tone === 'bad' ? 'bg-red-500' : 'bg-zinc-500';

  // md↑: 채팅 우측 사이드 패널(세로), md미만: 하단 패널.
  return (
    <div className="flex flex-col border-t border-zinc-700 bg-[#232428] md:h-full md:w-72 md:shrink-0 md:border-t-0 md:border-l">
      <div className="flex h-12 items-center justify-between border-b border-[#202225] px-3 sm:px-4 py-1.5 sm:py-2">
        <div className="flex items-center gap-2">
          <div className={`h-2 w-2 rounded-full ${toneColor} ${conn.tone === 'pending' || conn.tone === 'warn' ? 'animate-pulse' : ''}`} />
          <span className="text-xs font-medium text-green-400">🔊 {channelName}</span>
          {conn.text && conn.tone !== 'ok' && <span className="text-[10px] text-zinc-400">{conn.text}</span>}
        </div>
        {/* 펼치기/접기는 하단 패널(모바일)에서만 의미 — 우측 세로 패널에선 숨김 */}
        <button
          onClick={onToggleExpand}
          className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white md:hidden" aria-label={isExpanded ? '접기' : '펼치기'}
          title={isExpanded ? '접기' : '펼치기'}
        >
          {isExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </div>

      {/* 모바일: 접으면 숨김/펼치면 h-52. 데스크톱: 항상 표시하며 남은 높이를 채움. */}
      <div className={isExpanded ? 'h-52 md:flex-1 md:min-h-0' : 'hidden md:block md:flex-1 md:min-h-0'}>
        <VoiceRoom token={token} serverUrl={serverUrl} onLeave={onLeave} showRecording={showRecording} classId={classId} />
      </div>
    </div>
  );
}
