'use client';

import { useEffect, useState } from 'react';
import { Video as VideoIcon } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { useCameraStore } from '../store';

/**
 * 카메라 미점등 당사자 넛지 — 채팅/강의/음성/라운지 전 컨텍스트 단일 표면.
 * AppShell에 1회 마운트(LiveKit 룸 바깥). 서버 resolve가 `video:camera-nudge`를
 * user 룸으로 emit하면 표시.
 * "카메라 켜기":
 *  - 룸 밖(채팅): setUserEnabled(true).
 *  - 룸 안(강의/음성/라운지): `campfire:turn-camera-on` 윈도우 이벤트 → 룸 내 RoomCameraSync가
 *    LiveKit setCameraEnabled(true) 실행(브릿지).
 * 카메라 ON(localEnabled 또는 captureStream 점등) 되면 자동 해제.
 */
export function ChatCameraNudge({ socket }: { socket: Socket | null }) {
  const isInRoom = useCameraStore((s) => s.isInRoom);
  const localEnabled = useCameraStore((s) => s.localEnabled);
  const captureStream = useCameraStore((s) => s.captureStream);
  const setUserEnabled = useCameraStore((s) => s.setUserEnabled);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!socket) return;
    function onNudge() { setShow(true); }
    socket.on('video:camera-nudge', onNudge);
    return () => { socket.off('video:camera-nudge', onNudge); };
  }, [socket]);

  // 카메라 ON 되면 자동 해제 (채팅=localEnabled, 룸=captureStream 점등).
  useEffect(() => {
    if (show && (localEnabled || captureStream !== null)) setShow(false);
  }, [show, localEnabled, captureStream]);

  function turnOn() {
    if (isInRoom) {
      window.dispatchEvent(new Event('campfire:turn-camera-on'));
    } else {
      setUserEnabled(true);
    }
  }

  if (!show) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 backdrop-blur-sm p-6">
      <div className="flex max-w-sm flex-col items-center gap-4 rounded-2xl border-2 border-orange-500 bg-[#232428] px-8 py-7 text-center shadow-2xl">
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-orange-500/20 text-orange-400">
          <VideoIcon size={32} />
        </div>
        <div>
          <p className="text-lg font-bold text-white">카메라가 꺼져 있어요</p>
          <p className="mt-1 text-sm text-zinc-400">수업 참여를 위해 카메라를 켜주세요.</p>
        </div>
        <button
          onClick={turnOn}
          className="w-full rounded-lg bg-orange-600 px-4 py-3 text-sm font-semibold text-white hover:bg-orange-500"
        >
          카메라 켜기
        </button>
        <button onClick={() => setShow(false)} className="text-xs text-zinc-500 hover:text-zinc-300">나중에</button>
      </div>
    </div>
  );
}
