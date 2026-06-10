'use client';

import { useEffect, useRef, useState } from 'react';
import { useParticipants, useLocalParticipant, useConnectionQualityIndicator } from '@livekit/components-react';
import { Track, ConnectionQuality, type Participant } from 'livekit-client';
import { X, Mic, MicOff, Video as VideoIcon, VideoOff, Hand, MoreVertical, UserX, MicOff as MicOffMenu, Wifi, WifiOff, MonitorOff } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { UserProfilePopup } from '@/components/ui/UserProfilePopup';
import { useToast } from '@/components/ui/Toast';
import { useMonitorClipRequester } from '@/features/monitor/hooks/useMonitorClipRequester';
import { MonitorClipModal } from '@/features/monitor/components/MonitorClipModal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  getDefaultMemberInfo,
  getParticipantPopupPosition,
  isHandRaised,
  mapMembersByUserId,
  sortParticipantsForPanel,
} from './_lib';
import { parseUserId, isViewerIdentity } from '@/lib/livekit-identity';
import { useParticipantEvents } from '../hooks/useParticipantEvents';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';
import { isLectureModerator, ROLE_LABELS, type ClassRole } from '@campfire/shared';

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
  /** 모니터 클립 요청 권한 (ADMIN 또는 MANAGER만 — canModerate보다 좁음, 서버 게이트와 일치). */
  canMonitorClip?: boolean;
  /** DM 보내기 — 채팅과 동일하게 DM 생성 후 해당 DM으로 이동(AppShell에서 주입). */
  onNavigateDm?: (targetUserId: string) => void;
  onClose: () => void;
}

export function ParticipantsPanel({ classId, roomName, canModerate, canMonitorClip, onNavigateDm, onClose }: ParticipantsPanelProps) {
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const { toast } = useToast();
  const [members, setMembers] = useState<Record<string, MemberInfo>>({});
  const [popup, setPopup] = useState<{ member: MemberInfo; x: number; y: number } | null>(null);
  const { request, pending, ready, clearReady } = useMonitorClipRequester();
  const [clipTarget, setClipTarget] = useState<{ requestId: string; userName: string } | null>(null);

  // Android 하드웨어 백버튼: 패널이 열려 있으면(=마운트 시) 앱 종료 대신 패널을 닫는다.
  // 이 컴포넌트는 participantsOpen일 때만 마운트되므로 마운트=열림. onClose는 ref로 안정화.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!isNativeMobile()) return;
    return pushBackHandler(() => {
      // md+ 에선 패널이 인라인(오버레이 아님)이라 back을 소비하지 않고 앱 기본 동작에 맡긴다.
      if (window.matchMedia('(min-width: 768px)').matches) return false;
      onCloseRef.current();
      return true;
    });
  }, []);

  // 모든 participant의 attributes/mute/speaking 변화에 re-render — registry 패턴으로
  // 동일 instance 중복 attach를 방어해 listener 누수 차단(perf audit #3).
  useParticipantEvents();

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

  // 채팅과 동일하게 DM 생성 + 해당 DM으로 이동(상대 실시간 알림·사이드바 갱신 포함).
  // 실제 로직은 AppShell의 onNavigateDm에 위임 — DM 경로/소켓/상태를 한 곳에서 관리.
  function handleSendDm(targetUserId: string) {
    setPopup(null);
    onNavigateDm?.(targetUserId);
  }

  async function handleRequestClip(targetUserId: string) {
    if (!classId) return;
    const targetName = members[targetUserId]?.name ?? popup?.member.name ?? '';
    setPopup(null);
    const requestId = await request(targetUserId, classId);
    if (requestId) setClipTarget({ requestId, userName: targetName });
    else toast('영상 캡쳐 요청에 실패했습니다. 다시 시도해 주세요.', 'error');
  }

  return (
    <>
      {/* 모바일 backdrop — md+에서는 비활성 */}
      <div className="md:hidden fixed inset-0 z-[80] bg-black/50" onClick={onClose} aria-hidden="true" />
      <aside className="flex flex-col bg-surface-panel border-l border-border-strong h-full fixed inset-y-0 right-0 z-[81] w-[85vw] max-w-sm pt-[env(safe-area-inset-top)] md:pt-0 pb-[env(safe-area-inset-bottom)] md:pb-0 md:relative md:w-[360px] md:shrink-0 md:z-auto md:inset-auto">
      <header className="flex items-center justify-between border-b border-border-strong px-4 py-3">
        <h3 className="text-sm font-semibold text-foreground-strong">
          참가자 ({publishers.length})
          {viewers.length > 0 && (
            <span className="ml-1 text-[11px] font-normal text-subtle-foreground">· 시청 {viewers.length}</span>
          )}
        </h3>
        <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-hover hover:text-foreground-strong" aria-label="패널 닫기">
          <X size={16} />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        <ul className="divide-y divide-border-strong/60">
          {sorted.map((p) => (
            <ParticipantRow
              key={p.identity}
              participant={p}
              canModerate={canModerate}
              classId={classId}
              roomName={roomName}
              avatarUrl={members[p.identity]?.avatarUrl}
              memberRole={members[p.identity]?.role}
              onProfileClick={(e) => openProfile(p, e)}
            />
          ))}
        </ul>
        {absentMembers.length > 0 && (
          <>
            <div className="border-t border-border-strong bg-code-bg px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-subtle-foreground">
              미참가 ({absentMembers.length})
            </div>
            <ul className="divide-y divide-border-strong/60">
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
          canRequestClip={!!canMonitorClip && !!classId && popup.member.userId !== localParticipant.identity}
          onRequestClip={handleRequestClip}
          requestingClip={pending}
        />
      )}
      {clipTarget && ready && ready.requestId === clipTarget.requestId && (
        <MonitorClipModal
          requestId={ready.requestId}
          status={ready.status}
          userName={clipTarget.userName}
          onClose={() => { clearReady(); setClipTarget(null); }}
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
  memberRole,
  onProfileClick,
}: {
  participant: Participant;
  canModerate?: boolean;
  classId?: string;
  roomName?: string;
  avatarUrl?: string | null;
  memberRole?: string;
  onProfileClick: (e: React.MouseEvent) => void;
}) {
  const { quality } = useConnectionQualityIndicator({ participant });
  const [menuOpen, setMenuOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function closeMenu() {
    setMenuOpen(false);
    triggerRef.current?.focus();
  }

  const handRaised = isHandRaised(participant.attributes?.['handRaised']);
  const micOn = participant.isMicrophoneEnabled;
  const camOn = participant.isCameraEnabled;
  const screenShareOn = !!participant.getTrackPublication(Track.Source.ScreenShare)?.track;
  const speaking = participant.isSpeaking && micOn;
  const showActions = !!canModerate && !participant.isLocal;

  return (
    <li className={`relative flex items-center gap-2.5 px-3 py-2 transition-colors ${speaking ? 'bg-emerald-500/10' : 'hover:bg-hover'}`}>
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
            <span className="truncate text-[13px] text-foreground hover:underline">
              {participant.name ?? participant.identity}
              {participant.isLocal && <span className="ml-1 text-[10px] text-subtle-foreground">(나)</span>}
            </span>
            {memberRole && isLectureModerator(memberRole) && (
              <span className="shrink-0 rounded bg-orange-600/20 px-1 py-px text-[10px] font-medium text-orange-400">
                {ROLE_LABELS[memberRole as ClassRole] ?? memberRole}
              </span>
            )}
            {handRaised && <Hand size={11} className="shrink-0 animate-pulse text-amber-400" />}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-subtle-foreground">
            {micOn ? <Mic size={10} className={speaking ? 'text-emerald-400' : ''} /> : <MicOff size={10} className="text-red-400" />}
            {camOn ? <VideoIcon size={10} /> : <VideoOff size={10} className="text-faint-foreground" />}
            <ConnectionDot quality={quality} />
          </div>
        </div>
      </button>
      {showActions && (
        <div className="relative">
          <button
            ref={triggerRef}
            onClick={() => setMenuOpen((v) => !v)}
            className="rounded p-1 text-subtle-foreground hover:bg-control hover:text-foreground-strong"
            aria-label="참가자 메뉴"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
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
              onClose={closeMenu}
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
    <li className="flex items-center gap-2.5 px-3 py-1.5 opacity-60 hover:bg-hover hover:opacity-100 transition-opacity">
      <button
        type="button"
        onClick={onProfileClick}
        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
      >
        <Avatar userId={member.userId} name={member.name} avatarUrl={member.avatarUrl} size="sm" />
        <div className="min-w-0 flex-1">
          <span className="truncate text-[13px] text-muted-foreground hover:text-foreground-bright hover:underline">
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
    return <Wifi size={10} aria-label={label} role="img" className={quality === ConnectionQuality.Excellent ? 'text-emerald-400' : 'text-muted-foreground'} />;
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
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  async function doCall(
    endpoint: string,
    label: string,
    options?: { source?: 'microphone' | 'camera' | 'screen_share' },
  ) {
    if (!classId || !roomName) return;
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

  function call(
    endpoint: string,
    label: string,
    options?: { confirmMessage?: string; source?: 'microphone' | 'camera' | 'screen_share' },
  ) {
    if (options?.confirmMessage) {
      setConfirmState({
        message: options.confirmMessage,
        confirmLabel: label,
        onConfirm: () => { setConfirmState(null); void doCall(endpoint, label, options); },
      });
    } else {
      void doCall(endpoint, label, options);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  }

  return (
    <>
      {confirmState && (
        <ConfirmDialog
          message={confirmState.message}
          confirmLabel={confirmState.confirmLabel}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}
      <div
        className="fixed inset-0 z-40"
        onClick={onClose}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      />
      <div
        role="menu"
        aria-label="참가자 관리"
        className="absolute right-0 top-7 z-50 w-44 overflow-hidden rounded-md border border-control bg-hover shadow-xl"
        onKeyDown={handleKeyDown}
      >
        <button
          role="menuitem"
          disabled={!canMute || busy}
          onClick={() => call('mute', '마이크 끄기', { source: 'microphone' })}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-foreground-bright hover:bg-control disabled:cursor-not-allowed disabled:opacity-40"
        >
          <MicOffMenu size={12} /> 마이크 끄기
        </button>
        <button
          role="menuitem"
          disabled={!canDisableCam || busy}
          onClick={() => call('mute', '카메라 끄기', { source: 'camera' })}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-foreground-bright hover:bg-control disabled:cursor-not-allowed disabled:opacity-40"
        >
          <VideoOff size={12} /> 카메라 끄기
        </button>
        {canStopScreenShare && (
          <button
            role="menuitem"
            type="button"
            disabled={busy}
            onClick={() => call('mute', '화면공유 끄기', { source: 'screen_share' })}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-foreground-bright hover:bg-control disabled:cursor-not-allowed disabled:opacity-40"
          >
            <MonitorOff size={12} /> 화면공유 끄기
          </button>
        )}
        <button
          role="menuitem"
          disabled={!canLowerHand || busy}
          onClick={() => call('lower-hand', '손 내리기')}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-foreground-bright hover:bg-control disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Hand size={12} /> 손 내리기
        </button>
        <div className="border-t border-control" />
        <button
          role="menuitem"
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
