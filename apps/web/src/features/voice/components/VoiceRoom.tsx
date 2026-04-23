'use client';

import { useEffect, useState } from 'react';
import {
  LiveKitRoom,
  GridLayout,
  ParticipantTile,
  RoomAudioRenderer,
  MediaDeviceMenu,
  useTracks,
  useParticipants,
  useLocalParticipant,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Mic, MicOff, Video, VideoOff, MonitorUp, MonitorOff, Circle, Square } from 'lucide-react';
import '@livekit/components-styles';

export interface VoiceParticipantState {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  showRecording?: boolean;
  classId?: string;
}

function VoiceParticipants() {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.Microphone, withPlaceholder: false },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  return (
    <div className="flex-1 overflow-auto p-2">
      <GridLayout tracks={tracks} className="h-full">
        <ParticipantTile />
      </GridLayout>
    </div>
  );
}

function ParticipantStateMonitor() {
  const participants = useParticipants();
  const stateKey = participants.map((p) => `${p.identity}:${p.isMicrophoneEnabled}:${p.isSpeaking}`).join('|');

  useEffect(() => {
    const states: VoiceParticipantState[] = participants.map((p) => ({
      identity: p.identity,
      isMicrophoneEnabled: p.isMicrophoneEnabled,
      isSpeaking: p.isSpeaking,
    }));
    window.dispatchEvent(new CustomEvent('voice-participant-states', { detail: states }));
  }, [stateKey]);

  return null;
}

/** 커스텀 컨트롤바 — 디스코드 스타일 */
function CustomControlBar({ showRecording, classId }: { showRecording?: boolean; classId?: string }) {
  const { localParticipant } = useLocalParticipant();
  const [isRecording, setIsRecording] = useState(false);
  const [recordLoading, setRecordLoading] = useState(false);

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;
  const isScreenOn = localParticipant.isScreenShareEnabled;

  async function toggleRecording() {
    if (!classId) return;
    setRecordLoading(true);
    const method = isRecording ? 'DELETE' : 'POST';
    const res = await fetch('/api/v1/recording', {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId }),
    });
    if (res.ok) setIsRecording(!isRecording);
    setRecordLoading(false);
  }

  return (
    <div className="flex items-center justify-center gap-2 border-t border-zinc-800 bg-zinc-900/80 px-4 py-3">
      {/* 마이크 토글 + 장비 선택 */}
      <div className="flex items-center">
        <button
          onClick={() => localParticipant.setMicrophoneEnabled(!isMicOn)}
          className={`flex items-center gap-2 rounded-l-full px-4 py-2 text-sm font-medium transition-colors ${
            isMicOn
              ? 'bg-zinc-700 text-white hover:bg-zinc-600'
              : 'bg-red-600/80 text-white hover:bg-red-500'
          }`}
        >
          {isMicOn ? <Mic size={16} /> : <MicOff size={16} />}
          <span className="hidden sm:inline">{isMicOn ? '마이크' : '음소거'}</span>
        </button>
        <div className={`relative rounded-r-full border-l border-zinc-600/50 py-2 px-1.5 transition-colors ${
          isMicOn ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-red-600/80 hover:bg-red-500'
        }`}>
          <MediaDeviceMenu kind="audioinput" />
        </div>
      </div>

      {/* 카메라 토글 + 장비 선택 */}
      <div className="flex items-center">
        <button
          onClick={() => localParticipant.setCameraEnabled(!isCamOn)}
          className={`flex items-center gap-2 rounded-l-full px-4 py-2 text-sm font-medium transition-colors ${
            isCamOn
              ? 'bg-zinc-700 text-white hover:bg-zinc-600'
              : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'
          }`}
        >
          {isCamOn ? <Video size={16} /> : <VideoOff size={16} />}
          <span className="hidden sm:inline">{isCamOn ? '카메라' : '카메라 끔'}</span>
        </button>
        <div className={`relative rounded-r-full border-l border-zinc-600/50 py-2 px-1.5 transition-colors ${
          isCamOn ? 'bg-zinc-700 hover:bg-zinc-600' : 'bg-zinc-700/50 hover:bg-zinc-600'
        }`}>
          <MediaDeviceMenu kind="videoinput" />
        </div>
      </div>

      {/* 화면 공유 */}
      <button
        onClick={() => localParticipant.setScreenShareEnabled(!isScreenOn)}
        className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors ${
          isScreenOn
            ? 'bg-blue-600 text-white hover:bg-blue-500'
            : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'
        }`}
      >
        {isScreenOn ? <MonitorOff size={16} /> : <MonitorUp size={16} />}
        <span className="hidden sm:inline">{isScreenOn ? '공유 중지' : '화면 공유'}</span>
      </button>

      {/* 녹화 — 강사만 */}
      {showRecording && (
        <>
          <div className="mx-1 h-6 w-px bg-zinc-700" />
          <button
            onClick={toggleRecording}
            disabled={recordLoading}
            className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50 ${
              isRecording
                ? 'bg-red-600 text-white hover:bg-red-500'
                : 'bg-zinc-700/50 text-zinc-400 hover:bg-zinc-600 hover:text-white'
            }`}
          >
            {isRecording ? (
              <>
                <Square size={14} className="fill-current" />
                <span className="hidden sm:flex items-center gap-1.5">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-400" />
                  녹화 중
                </span>
              </>
            ) : (
              <>
                <Circle size={14} className="text-red-400" />
                <span className="hidden sm:inline">녹화</span>
              </>
            )}
          </button>
        </>
      )}
    </div>
  );
}

export function VoiceRoom({ token, serverUrl, onLeave, showRecording, classId }: VoiceRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      data-lk-theme="default"
      audio={true}
      video={false}
      className="flex h-full flex-col"
    >
      <VoiceParticipants />
      <CustomControlBar showRecording={showRecording} classId={classId} />
      <RoomAudioRenderer />
      <ParticipantStateMonitor />
    </LiveKitRoom>
  );
}
