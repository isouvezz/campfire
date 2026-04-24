'use client';

import { useState } from 'react';
import { Circle, Square } from 'lucide-react';

interface RecordingControlProps {
  classId: string;
  roomName: string;
}

export function RecordingControl({ classId, roomName }: RecordingControlProps) {
  const [isRecording, setIsRecording] = useState(false);
  const [egressId, setEgressId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startRecording() {
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/recording', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, roomName }),
      });
      if (res.ok) {
        const json = await res.json() as { data: { egressId: string } };
        setEgressId(json.data.egressId);
        setIsRecording(true);
      } else {
        const err = await res.json() as { error?: { message?: string } };
        setError(err.error?.message ?? '녹화 시작 실패');
      }
    } catch {
      setError('네트워크 오류');
    }
    setIsLoading(false);
  }

  async function stopRecording() {
    if (!egressId) return;
    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/recording', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ egressId, classId }),
      });
      if (res.ok) {
        setIsRecording(false);
        setEgressId(null);
      }
    } catch {
      setError('녹화 중지 실패');
    }
    setIsLoading(false);
  }

  return (
    <div className="rounded-lg border border-zinc-700 bg-zinc-800/50 p-3">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-zinc-400">녹화</h4>
        {isRecording && (
          <div className="flex items-center gap-1">
            <div className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
            <span className="text-[10px] text-red-400">REC</span>
          </div>
        )}
      </div>

      {error && <p className="mt-1 text-[10px] text-red-400">{error}</p>}

      <button
        onClick={isRecording ? stopRecording : startRecording}
        disabled={isLoading}
        className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium disabled:opacity-50 ${
          isRecording
            ? 'bg-red-600 text-white hover:bg-red-500'
            : 'bg-[#232428] text-zinc-300 hover:bg-zinc-800'
        }`}
      >
        {isRecording ? (
          <>
            <Square size={12} />
            <span>{isLoading ? '중지 중...' : '녹화 중지'}</span>
          </>
        ) : (
          <>
            <Circle size={12} className="text-red-400" />
            <span>{isLoading ? '시작 중...' : '녹화 시작'}</span>
          </>
        )}
      </button>
    </div>
  );
}
