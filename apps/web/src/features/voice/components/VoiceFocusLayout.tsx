'use client';

import { useRef } from 'react';
import { VideoTrack, type TrackReference } from '@livekit/components-react';
import { Maximize2, X } from 'lucide-react';
import type { Participant } from 'livekit-client';
import { VoiceTile } from './VoiceTile';
import { toggleScreenShareFullscreen } from './_lib';

interface VoiceFocusLayoutProps {
  /** 크게 표시할 공유 트랙 */
  focusedShare: TrackReference;
  /** 다른 공유 트랙들(2개 이상일 때 전환용 썸네일) */
  otherShares: TrackReference[];
  /** 카메라 썸네일로 표시할 참가자들(전원) */
  participants: Participant[];
  /** 다른 공유 선택 */
  onSelectShare: (sid: string) => void;
  /** 포커스 닫기(그리드로 복귀) */
  onClose: () => void;
}

/**
 * 화상 채널 화면공유 포커스 레이아웃 — #vc-grid-slot 내부에서 렌더.
 * 강의 FocusParticipants 패턴: 큰 공유 타일(좌/위) + 참가자 카메라 썸네일 스트립(우 180px / 모바일 하단 가로).
 */
export function VoiceFocusLayout({
  focusedShare,
  otherShares,
  participants,
  onSelectShare,
  onClose,
}: VoiceFocusLayoutProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const presenterName = focusedShare.participant.name || focusedShare.participant.identity;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-2 sm:flex-row">
      {/* 큰 공유 타일 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        <div
          ref={stageRef}
          className="group/stage relative min-h-0 flex-1 cursor-pointer overflow-hidden rounded-lg bg-[#1a1b1e]"
          onDoubleClick={() => void toggleScreenShareFullscreen(stageRef.current)}
          title="더블클릭하여 전체화면 (ESC로 해제)"
        >
          <VideoTrack trackRef={focusedShare} className="!h-full !w-full object-contain" />
          <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/55 px-2 py-1 text-xs text-white">
            {presenterName}님의 화면
          </div>
          <div className="absolute right-2 top-2 flex gap-1.5">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); void toggleScreenShareFullscreen(stageRef.current); }}
              className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
              title="전체화면"
              aria-label="전체화면"
            >
              <Maximize2 size={16} />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onClose(); }}
              className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
              title="공유 화면 닫기"
              aria-label="공유 화면 닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        {/* 공유 2개 이상이면 공유 전환 썸네일(큰 타일 아래 가로) */}
        {otherShares.length > 0 && (
          <div className="flex shrink-0 gap-2 overflow-x-auto">
            {[focusedShare, ...otherShares].map((tr) => {
              const sid = tr.publication?.trackSid ?? tr.participant.identity;
              const isFocused = sid === (focusedShare.publication?.trackSid ?? focusedShare.participant.identity);
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={() => onSelectShare(sid)}
                  className={`relative aspect-video h-14 shrink-0 overflow-hidden rounded-md ${isFocused ? 'ring-2 ring-green-500' : 'opacity-70 hover:opacity-100'}`}
                  title={tr.participant.name || tr.participant.identity}
                >
                  <VideoTrack trackRef={tr} className="!h-full !w-full object-cover" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 참가자 카메라 썸네일 스트립 — 데스크톱 우측 180px 세로 / 모바일 하단 가로 */}
      <aside className="w-full min-w-0 shrink-0 overflow-hidden sm:w-[180px] sm:overflow-y-auto">
        <div className="flex flex-row gap-2 overflow-x-auto p-0.5 sm:flex-col sm:overflow-x-visible">
          {participants.map((p) => (
            <div key={p.identity} className="h-20 w-28 shrink-0 sm:h-auto sm:w-auto">
              <VoiceTile participant={p} />
            </div>
          ))}
        </div>
      </aside>
    </div>
  );
}
