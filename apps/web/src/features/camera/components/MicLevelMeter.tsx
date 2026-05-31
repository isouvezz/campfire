'use client';

import { useEffect, useState } from 'react';
import { micLevelFromTimeDomain } from '../lib/mic-level';

/** 주어진 MediaStream의 오디오를 analyser로 측정해 16칸 레벨 바 렌더. stream 없으면 0. */
export function MicLevelMeter({ stream }: { stream: MediaStream | null }) {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    const audioTrack = stream?.getAudioTracks()[0];
    if (!stream || !audioTrack) { setLevel(0); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const audioCtx = new Ctx();
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buf = new Uint8Array(analyser.frequencyBinCount);
    let raf = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(buf);
      setLevel(micLevelFromTimeDomain(buf));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      audioCtx.close().catch(() => {});
    };
  }, [stream]);

  const segments = 16;
  const filled = Math.round(level * segments);
  return (
    <div className="flex h-3 w-full gap-0.5 rounded-md bg-zinc-900 p-1">
      {Array.from({ length: segments }).map((_, i) => (
        <div
          key={i}
          className={`flex-1 rounded-sm transition-colors ${
            i < filled
              ? i < segments * 0.7 ? 'bg-emerald-500' : i < segments * 0.9 ? 'bg-amber-400' : 'bg-red-500'
              : 'bg-zinc-800'
          }`}
        />
      ))}
    </div>
  );
}
