'use client';

import { useEffect, useState } from 'react';
import { useParticipants, useConnectionQualityIndicator } from '@livekit/components-react';
import { ParticipantEvent, ConnectionQuality, type Participant } from 'livekit-client';
import { X, Mic, MicOff, Video as VideoIcon, VideoOff, Hand, MoreVertical, UserX, MicOff as MicOffMenu, Wifi, WifiOff } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';

interface ParticipantsPanelProps {
  classId?: string;
  roomName?: string;
  /** 강사·관리자 권한 (액션 메뉴 노출) */
  canModerate?: boolean;
  onClose: () => void;
}

function isHandRaised(value: string | undefined): boolean {
  return !!value && value !== 'false';
}

function handRaisedAt(value: string | undefined): number {
  if (!isHandRaised(value)) return Number.POSITIVE_INFINITY;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

export function ParticipantsPanel({ classId, roomName, canModerate, onClose }: ParticipantsPanelProps) {
  const participants = useParticipants();
  const [, setTick] = useState(0);

  // 참가자 attributes / mute 상태 변경 감지 → 리렌더
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    participants.forEach((p) => {
      p.on(ParticipantEvent.AttributesChanged, bump);
      p.on(ParticipantEvent.TrackMuted, bump);
      p.on(ParticipantEvent.TrackUnmuted, bump);
      p.on(ParticipantEvent.IsSpeakingChanged, bump);
    });
    return () => {
      participants.forEach((p) => {
        p.off(ParticipantEvent.AttributesChanged, bump);
        p.off(ParticipantEvent.TrackMuted, bump);
        p.off(ParticipantEvent.TrackUnmuted, bump);
        p.off(ParticipantEvent.IsSpeakingChanged, bump);
      });
    };
  }, [participants]);

  const sorted = [...participants].sort((a, b) => {
    // 본인은 맨 위, 그 다음 손 든 사람(시간순), 나머지는 이름순
    if (a.isLocal) return -1;
    if (b.isLocal) return 1;
    const ah = handRaisedAt(a.attributes?.['handRaised']);
    const bh = handRaisedAt(b.attributes?.['handRaised']);
    if (ah !== bh) return ah - bh;
    return (a.name ?? a.identity).localeCompare(b.name ?? b.identity);
  });

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-l border-[#202225] bg-[#232428]">
      <header className="flex items-center justify-between border-b border-[#202225] px-4 py-3">
        <h3 className="text-sm font-semibold text-white">참가자 ({participants.length})</h3>
        <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="패널 닫기">
          <X size={16} />
        </button>
      </header>
      <ul className="flex-1 divide-y divide-[#202225]/60 overflow-y-auto">
        {sorted.map((p) => (
          <ParticipantRow key={p.identity} participant={p} canModerate={canModerate} classId={classId} roomName={roomName} />
        ))}
      </ul>
    </aside>
  );
}

function ParticipantRow({
  participant,
  canModerate,
  classId,
  roomName,
}: {
  participant: Participant;
  canModerate?: boolean;
  classId?: string;
  roomName?: string;
}) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const [menuOpen, setMenuOpen] = useState(false);

  const handRaised = isHandRaised(participant.attributes?.['handRaised']);
  const micOn = participant.isMicrophoneEnabled;
  const camOn = participant.isCameraEnabled;
  const speaking = participant.isSpeaking && micOn;
  const showActions = !!canModerate && !participant.isLocal;

  return (
    <li className={`relative flex items-center gap-2.5 px-3 py-2 transition-colors ${speaking ? 'bg-emerald-500/10' : 'hover:bg-zinc-800/40'}`}>
      <Avatar userId={participant.identity} name={participant.name ?? participant.identity} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-[13px] text-zinc-100">
            {participant.name ?? participant.identity}
            {participant.isLocal && <span className="ml-1 text-[10px] text-zinc-500">(나)</span>}
          </span>
          {handRaised && <Hand size={11} className="shrink-0 animate-pulse text-amber-400" />}
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-zinc-500">
          {micOn ? <Mic size={10} className={speaking ? 'text-emerald-400' : ''} /> : <MicOff size={10} className="text-red-400" />}
          {camOn ? <VideoIcon size={10} /> : <VideoOff size={10} className="text-zinc-600" />}
          <ConnectionDot quality={quality} />
        </div>
      </div>
      {showActions && (
        <div className="relative">
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-white"
            aria-label="참가자 메뉴"
          >
            <MoreVertical size={14} />
          </button>
          {menuOpen && (
            <ParticipantMenu
              participant={participant}
              classId={classId}
              roomName={roomName}
              canMute={micOn}
              canLowerHand={handRaised}
              onClose={() => setMenuOpen(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function ConnectionDot({ quality }: { quality: ConnectionQuality }) {
  if (quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good) {
    return <Wifi size={10} className={quality === ConnectionQuality.Excellent ? 'text-emerald-400' : 'text-zinc-400'} />;
  }
  if (quality === ConnectionQuality.Poor) return <Wifi size={10} className="text-amber-400" />;
  if (quality === ConnectionQuality.Lost) return <WifiOff size={10} className="text-red-400" />;
  return null;
}

function ParticipantMenu({
  participant,
  classId,
  roomName,
  canMute,
  canLowerHand,
  onClose,
}: {
  participant: Participant;
  classId?: string;
  roomName?: string;
  canMute: boolean;
  canLowerHand: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function call(endpoint: string, label: string, confirmMessage?: string) {
    if (!classId || !roomName) return;
    if (confirmMessage && !confirm(confirmMessage)) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/livekit/participant/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId, roomName, identity: participant.identity }),
      });
      if (res.ok) {
        toast(`${label} 완료`, 'success');
        onClose();
      } else {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        toast(err?.error?.message ?? `${label} 실패`, 'error');
      }
    } catch {
      toast('네트워크 오류', 'error');
    }
    setBusy(false);
  }

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div className="absolute right-0 top-7 z-50 w-44 overflow-hidden rounded-md border border-zinc-700 bg-zinc-800 shadow-xl">
        <button
          disabled={!canMute || busy}
          onClick={() => call('mute', '마이크 끄기')}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <MicOffMenu size={12} /> 마이크 끄기
        </button>
        <button
          disabled={!canLowerHand || busy}
          onClick={() => call('lower-hand', '손 내리기')}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Hand size={12} /> 손 내리기
        </button>
        <div className="border-t border-zinc-700" />
        <button
          disabled={busy}
          onClick={() => call('remove', '내보내기', `${participant.name ?? participant.identity}님을 강의실에서 내보낼까요?`)}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/15 disabled:opacity-40"
        >
          <UserX size={12} /> 내보내기
        </button>
      </div>
    </>
  );
}
