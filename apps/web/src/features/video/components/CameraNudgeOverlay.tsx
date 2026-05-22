'use client';

import { useEffect, useState } from 'react';
import { Video as VideoIcon } from 'lucide-react';
import { useLocalParticipant } from '@livekit/components-react';
import type { Socket } from 'socket.io-client';

interface Props {
  socket: Socket | null;
  classId: string;
  /** 본인 userId — nudge는 user:{userId} 룸으로만 오지만 방어적으로 classId도 매칭. */
}

/**
 * 카메라 미점등 당사자 넛지 — 임계 초과 시 스케줄러가 `video:camera-nudge` emit.
 * 화면 중앙에 무시하기 어려운 큰 오버레이 + [카메라 켜기] 버튼. 카메라 ON 되면 자동 해제.
 * VideoRoom의 LiveKitRoom 컨텍스트 안에서 렌더(full/pip 무관).
 */
export function CameraNudgeOverlay({ socket, classId }: Props) {
  // isCameraEnabled는 hook이 제공하는 reactive 값 — 카메라 상태 변화 시 재렌더됨.
  // (localParticipant.isCameraEnabled 직접 read는 같은 객체 ref라 재렌더 안 돼 stale.)
  const { localParticipant, isCameraEnabled } = useLocalParticipant();
  const [offMinutes, setOffMinutes] = useState<number | null>(null);

  // 넛지 수신
  useEffect(() => {
    if (!socket) return;
    function onNudge(data: { classId: string; offMinutes: number }) {
      if (data.classId !== classId) return;
      setOffMinutes(data.offMinutes);
    }
    socket.on('video:camera-nudge', onNudge);
    return () => { socket.off('video:camera-nudge', onNudge); };
  }, [socket, classId]);

  // 카메라 ON 되면 자동 해제 (reactive isCameraEnabled 기반).
  useEffect(() => {
    if (offMinutes !== null && isCameraEnabled) setOffMinutes(null);
  }, [offMinutes, isCameraEnabled]);

  if (offMinutes === null) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 rounded-2xl border-2 border-orange-500 bg-[#232428] px-8 py-7 text-center shadow-2xl">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-orange-500/20 text-orange-400">
          <VideoIcon size={32} />
        </div>
        <div>
          <p className="text-lg font-bold text-white">카메라가 {offMinutes}분째 꺼져 있어요</p>
          <p className="mt-1 text-sm text-zinc-400">강의 참여를 위해 카메라를 켜주세요.</p>
        </div>
        <button
          onClick={() => { void localParticipant.setCameraEnabled(true); }}
          className="w-full rounded-lg bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-500"
        >
          카메라 켜기
        </button>
        <button
          onClick={() => setOffMinutes(null)}
          className="text-xs text-zinc-500 hover:text-zinc-300"
        >
          나중에
        </button>
      </div>
    </div>
  );
}
