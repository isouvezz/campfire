'use client';

import { useEffect, useState } from 'react';
import { useParticipants, useLocalParticipant, useConnectionQualityIndicator, useRoomContext } from '@livekit/components-react';
import { Track, ParticipantEvent, RoomEvent, ConnectionQuality, type Participant } from 'livekit-client';
import { X, Mic, MicOff, Video as VideoIcon, VideoOff, Hand, MoreVertical, UserX, MicOff as MicOffMenu, Wifi, WifiOff, MonitorOff } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { UserProfilePopup } from '@/components/ui/UserProfilePopup';
import { useToast } from '@/components/ui/Toast';
import {
  getDefaultMemberInfo,
  getParticipantPopupPosition,
  isHandRaised,
  mapMembersByUserId,
  sortParticipantsForPanel,
} from './_lib';
import { parseUserId, isViewerIdentity } from '@/lib/livekit-identity';

interface MemberInfo {
  userId: string;
  name: string;
  email?: string;
  avatarUrl?: string | null;
  role: string;
  status?: string;
}

interface ParticipantsPanelProps {
  classId?: string;
  roomName?: string;
  /** 강사·관리자 권한 (액션 메뉴 노출) */
  canModerate?: boolean;
  onClose: () => void;
}

export function ParticipantsPanel({ classId, roomName, canModerate, onClose }: ParticipantsPanelProps) {
  const room = useRoomContext();
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const [, setTick] = useState(0);
  const [members, setMembers] = useState<Record<string, MemberInfo>>({});
  const [popup, setPopup] = useState<{ member: MemberInfo; x: number; y: number } | null>(null);

  // 클래스 멤버 정보 fetch — 프로필 팝업에 표시할 avatarUrl/role/email 조달
  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/members`).then(async (r) => {
      if (!r.ok) {
        if (!cancelled) console.warn('[participants] members fetch 응답 비정상', r.status);
        return;
      }
      if (cancelled) return;
      const json = await r.json() as { data: MemberInfo[] };
      if (!cancelled) setMembers(mapMembersByUserId(json.data));
    }).catch((err) => {
      if (!cancelled) console.warn('[participants] members fetch 에러', err);
    });
    return () => { cancelled = true; };
  }, [classId]);

  // participant 변화 시마다 폭주하지 않도록 Room 이벤트 기반으로 한 번만 attach,
  // ParticipantConnected/Disconnected에서 동적으로 add/remove.
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const attach = (p: Participant) => {
      p.on(ParticipantEvent.AttributesChanged, bump);
      p.on(ParticipantEvent.TrackMuted, bump);
      p.on(ParticipantEvent.TrackUnmuted, bump);
      p.on(ParticipantEvent.IsSpeakingChanged, bump);
    };
    const detach = (p: Participant) => {
      p.off(ParticipantEvent.AttributesChanged, bump);
      p.off(ParticipantEvent.TrackMuted, bump);
      p.off(ParticipantEvent.TrackUnmuted, bump);
      p.off(ParticipantEvent.IsSpeakingChanged, bump);
    };

    attach(room.localParticipant);
    room.remoteParticipants.forEach(attach);
    room.on(RoomEvent.ParticipantConnected, attach);
    room.on(RoomEvent.ParticipantDisconnected, detach);

    return () => {
      detach(room.localParticipant);
      room.remoteParticipants.forEach(detach);
      room.off(RoomEvent.ParticipantConnected, attach);
      room.off(RoomEvent.ParticipantDisconnected, detach);
    };
  }, [room]);

  // publisher / viewer 분류 — viewer는 identity prefix(:viewer-)로 판별.
  // 헤더 카운트는 publisher만, viewer는 별도 카운트.
  const publishers = participants.filter((p) => !isViewerIdentity(p.identity));
  const viewers = participants.filter((p) => isViewerIdentity(p.identity));
  const sorted = sortParticipantsForPanel(publishers);

  // 미참가자 = 클래스 멤버 - 어떤 mode로든 입장한 user 집합.
  // viewer만 입장한 학생도 "강의 참여 중"이라 absent에서 제외 (UX 모순 방지).
  // BOT 계정은 미참가자 목록에 노출하지 않음(role !== 'BOT').
  const presentUserIds = new Set(participants.map((p) => parseUserId(p.identity)));
  const absentMembers = Object.values(members)
    .filter((m) => !presentUserIds.has(m.userId) && m.role !== 'BOT')
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));

  function openProfile(p: Participant, e: React.MouseEvent) {
    const m = members[p.identity] ?? getDefaultMemberInfo(p);
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { x, y } = getParticipantPopupPosition(rect);
    setPopup({ member: m, x, y });
  }

  function openAbsentProfile(m: MemberInfo, e: React.MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { x, y } = getParticipantPopupPosition(rect);
    setPopup({ member: m, x, y });
  }

  async function handleSendDm(targetUserId: string) {
    setPopup(null);
    try {
      const res = await fetch('/api/v1/dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      if (res.ok) toast('DM 채널이 생성되었습니다', 'success');
      else toast('DM 생성 실패', 'error');
    } catch {
      toast('네트워크 오류', 'error');
    }
  }

  return (
    <>
      {/* 모바일 backdrop — md+에서는 비활성 */}
      <div className="md:hidden fixed inset-0 z-[80] bg-black/50" onClick={onClose} aria-hidden="true" />
      <aside className="flex flex-col bg-[#232428] border-l border-[#202225] h-full fixed inset-y-0 right-0 z-[81] w-[85vw] max-w-xs md:relative md:w-72 md:shrink-0 md:z-auto md:inset-auto">
      <header className="flex items-center justify-between border-b border-[#202225] px-4 py-3">
        <h3 className="text-sm font-semibold text-white">
          참가자 ({publishers.length})
          {viewers.length > 0 && (
            <span className="ml-1 text-[11px] font-normal text-zinc-500">· 시청 {viewers.length}</span>
          )}
        </h3>
        <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="패널 닫기">
          <X size={16} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        <ul className="divide-y divide-[#202225]/60">
          {sorted.map((p) => (
            <ParticipantRow
              key={p.identity}
              participant={p}
              canModerate={canModerate}
              classId={classId}
              roomName={roomName}
              avatarUrl={members[p.identity]?.avatarUrl}
              onProfileClick={(e) => openProfile(p, e)}
            />
          ))}
        </ul>
        {absentMembers.length > 0 && (
          <>
            <div className="border-t border-[#202225] bg-[#1e1f22] px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
              미참가 ({absentMembers.length})
            </div>
            <ul className="divide-y divide-[#202225]/60">
              {absentMembers.map((m) => (
                <AbsentMemberRow key={m.userId} member={m} onProfileClick={(e) => openAbsentProfile(m, e)} />
              ))}
            </ul>
          </>
        )}
      </div>
      {popup && (
        <UserProfilePopup
          userId={popup.member.userId}
          userName={popup.member.name}
          userAvatarUrl={popup.member.avatarUrl}
          userEmail={popup.member.email}
          userRole={popup.member.role}
          userStatus={popup.member.status}
          currentUserId={localParticipant.identity}
          position={{ x: popup.x, y: popup.y }}
          onClose={() => setPopup(null)}
          onSendDM={handleSendDm}
          onMention={() => setPopup(null)}
        />
      )}
      </aside>
    </>
  );
}

function ParticipantRow({
  participant,
  canModerate,
  classId,
  roomName,
  avatarUrl,
  onProfileClick,
}: {
  participant: Participant;
  canModerate?: boolean;
  classId?: string;
  roomName?: string;
  avatarUrl?: string | null;
  onProfileClick: (e: React.MouseEvent) => void;
}) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const [menuOpen, setMenuOpen] = useState(false);

  const handRaised = isHandRaised(participant.attributes?.['handRaised']);
  const micOn = participant.isMicrophoneEnabled;
  const camOn = participant.isCameraEnabled;
  const screenShareOn = !!participant.getTrackPublication(Track.Source.ScreenShare)?.track;
  const speaking = participant.isSpeaking && micOn;
  const showActions = !!canModerate && !participant.isLocal;

  return (
    <li className={`relative flex items-center gap-2.5 px-3 py-2 transition-colors ${speaking ? 'bg-emerald-500/10' : 'hover:bg-zinc-800/40'}`}>
      {/* 아바타 + 이름 영역 클릭 시 프로필 팝업 */}
      <button
        type="button"
        onClick={onProfileClick}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        {/* LiveKit identity == DB userId (apps/web/src/app/api/livekit/token/route.ts token 발급 시 보장) */}
        <Avatar userId={participant.identity} name={participant.name ?? participant.identity} avatarUrl={avatarUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] text-zinc-100 hover:underline">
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
      </button>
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
              canDisableCam={camOn}
              canStopScreenShare={screenShareOn}
              canLowerHand={handRaised}
              onClose={() => setMenuOpen(false)}
            />
          )}
        </div>
      )}
    </li>
  );
}

function AbsentMemberRow({
  member,
  onProfileClick,
}: {
  member: MemberInfo;
  onProfileClick: (e: React.MouseEvent) => void;
}) {
  return (
    <li className="flex items-center gap-2.5 px-3 py-2 opacity-60 hover:bg-zinc-800/40 hover:opacity-100 transition-opacity">
      <button
        type="button"
        onClick={onProfileClick}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <Avatar userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <span className="truncate text-[13px] text-zinc-400 hover:text-zinc-200 hover:underline">
            {member.name}
          </span>
        </div>
      </button>
    </li>
  );
}

function ConnectionDot({ quality }: { quality: ConnectionQuality }) {
  // 색상 외 텍스트로도 상태 전달 — colorblind/screen reader 사용자 접근성.
  if (quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good) {
    const label = quality === ConnectionQuality.Excellent ? '연결 양호' : '연결 보통';
    return <Wifi size={10} aria-label={label} role="img" className={quality === ConnectionQuality.Excellent ? 'text-emerald-400' : 'text-zinc-400'} />;
  }
  if (quality === ConnectionQuality.Poor) return <Wifi size={10} aria-label="연결 불안정" role="img" className="text-amber-400" />;
  if (quality === ConnectionQuality.Lost) return <WifiOff size={10} aria-label="연결 끊김" role="img" className="text-red-400" />;
  return null;
}

function ParticipantMenu({
  participant,
  classId,
  roomName,
  canMute,
  canDisableCam,
  canStopScreenShare,
  canLowerHand,
  onClose,
}: {
  participant: Participant;
  classId?: string;
  roomName?: string;
  canMute: boolean;
  canDisableCam: boolean;
  canStopScreenShare: boolean;
  canLowerHand: boolean;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  async function call(
    endpoint: string,
    label: string,
    options?: { confirmMessage?: string; source?: 'microphone' | 'camera' | 'screen_share' },
  ) {
    if (!classId || !roomName) return;
    if (options?.confirmMessage && !confirm(options.confirmMessage)) return;
    setBusy(true);
    try {
      const payload: Record<string, string> = { classId, roomName, identity: participant.identity };
      if (options?.source) payload['source'] = options.source;
      const res = await fetch(`/api/v1/livekit/participant/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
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
          onClick={() => call('mute', '마이크 끄기', { source: 'microphone' })}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <MicOffMenu size={12} /> 마이크 끄기
        </button>
        <button
          disabled={!canDisableCam || busy}
          onClick={() => call('mute', '카메라 끄기', { source: 'camera' })}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <VideoOff size={12} /> 카메라 끄기
        </button>
        {canStopScreenShare && (
          <button
            type="button"
            disabled={busy}
            onClick={() => call('mute', '화면공유 끄기', { source: 'screen_share' })}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <MonitorOff size={12} /> 화면공유 끄기
          </button>
        )}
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
          onClick={() => call('remove', '내보내기', { confirmMessage: `${participant.name ?? participant.identity}님을 강의실에서 내보낼까요?` })}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/15 disabled:opacity-40"
        >
          <UserX size={12} /> 내보내기
        </button>
      </div>
    </>
  );
}
