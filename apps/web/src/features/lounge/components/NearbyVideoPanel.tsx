'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, Loader2, Mic } from 'lucide-react';
import { ParticipantTile, useLocalParticipant, useRemoteParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { RemoteTrackPublication, Track } from 'livekit-client';
import type { LocalParticipant, RemoteParticipant } from 'livekit-client';
import { ROLE_LABELS, ROLE_ORDER } from '@campfire/shared';
import type { ClassRole } from '@campfire/shared';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { getMemberRoleNameColorClass, sortRoleKeysByOrder } from '@/features/chat/components/_lib';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import { distance } from '../lib/geometry';
import type { RemotePositions } from '../controllers/RemoteCharactersController';
import { isPowerUserLounge } from '../lib/role-utils';

interface ParticipantMeta {
  loungeRole?: string;
  loungeCharacter?: string;
}

function parseMeta(raw: string | undefined): ParticipantMeta {
  if (!raw) return {};
  try { return JSON.parse(raw) as ParticipantMeta; } catch { return {}; }
}

/** Member record fetched from /api/v1/classes/{classId}/members */
interface MemberRecord {
  userId: string;
  name: string;
  avatarUrl?: string | null;
  role: string;
  statusMessage: string | null;
  statusEmoji: string | null;
}

interface Props {
  myPosition: { x: number; y: number };
  remotePositions: RemotePositions;
  isMobile: boolean;
  megaphoneOn: Map<string, boolean>;
  loungeRole: string;
  classId?: string;
  onTeleportToUser?: (identity: string) => void;
  onMemberOpenProfile?: (
    userId: string,
    userName: string,
    userRole: string,
    avatarUrl: string | null,
    e: React.MouseEvent,
  ) => void;
}

export function NearbyVideoPanel({ myPosition, remotePositions, isMobile, megaphoneOn: _megaphoneOn, loungeRole, classId, onTeleportToUser, onMemberOpenProfile }: Props) {
  const [view, setView] = useState<'nearby' | 'all'>('nearby');
  const remoteParticipants = useRemoteParticipants({});
  const { localParticipant } = useLocalParticipant() as { localParticipant: LocalParticipant | undefined };
  const speakingList = useSpeakingParticipants();
  const speakingSet = useMemo(() => new Set(speakingList.map((p) => p.identity)), [speakingList]);
  const cap = isMobile ? SPATIAL_DEFAULTS.nearbyVideoCapMobile : SPATIAL_DEFAULTS.nearbyVideoCapDesktop;
  const isPowerUser = isPowerUserLounge(loungeRole);

  // Fetch class member records to fill avatar/role/statusMessage
  const [memberMap, setMemberMap] = useState<Map<string, MemberRecord>>(new Map());
  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/members`)
      .then((r) => r.ok ? r.json() as Promise<{ data: MemberRecord[] }> : Promise.reject())
      .then((json) => {
        if (cancelled) return;
        const map = new Map<string, MemberRecord>();
        for (const m of json.data) map.set(m.userId, m);
        setMemberMap(map);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  /** Nearby: only inside earshot radius, sorted by distance, capped */
  const sorted = useMemo(() => {
    return remoteParticipants
      .map((p) => {
        const pos = remotePositions.get(p.identity);
        if (!pos) return null;
        return { participant: p, dist: distance(myPosition, pos) };
      })
      .filter(
        (x): x is { participant: RemoteParticipant; dist: number } =>
          x !== null && x.dist <= SPATIAL_DEFAULTS.maxHearableDistance,
      )
      .sort((a, b) => a.dist - b.dist)
      .slice(0, cap);
  }, [remoteParticipants, remotePositions, myPosition.x, myPosition.y, cap]);

  const visibleIds = useMemo(() => new Set(sorted.map((s) => s.participant.identity)), [sorted]);

  // Subscribe boundary가 자주 토글되면 LiveKit이 video stream 재협상 → 끊김.
  // (1) sorted 변동마다 새 Set reference → useEffect 빈번 재실행을 안정 string key로 묶음
  // (2) 250ms debounce — 위치 walk·spawn으로 ids가 빠르게 변동해도 안정화된 최종 set만 적용
  // (3) DWELL 2초 — 스쳐 지나가는 사람은 subscribe하지 않음, 멈춰서 dwell 시간 채운 사람만 subscribe
  //     → tile은 즉시 skeleton 표시(연결 중...), 이탈은 즉시 unsubscribe + tile 제거
  const visibleIdsKey = useMemo(
    () => [...visibleIds].sort().join('|'),
    [visibleIds],
  );
  const visibleIdsRef = useRef(visibleIds);
  visibleIdsRef.current = visibleIds;

  // dwell: 2초 이상 spatial 범위 안에 머문 사용자만 setSubscribed(true).
  // loadingIds: dwell 시간 채우는 중인 사용자(tile에 skeleton 표시).
  // subscribedByDwellRef: 이미 dwell 통과해 subscribe 처리한 사용자.
  //   pub.isSubscribed는 SDK signaling 응답 받기 전엔 false 상태가 유지되어
  //   다음 cycle에서 새 dwell timer가 시작되는 race가 발생함. 직접 추적이 truth source.
  const DWELL_MS = 2000;
  const [loadingIds, setLoadingIds] = useState<Set<string>>(new Set());
  const dwellTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const subscribedByDwellRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => {
      const set = visibleIdsRef.current;
      const toAddLoading: string[] = [];
      const toRemoveLoading: string[] = [];
      for (const p of remoteParticipants) {
        const pub = p.getTrackPublication(Track.Source.Camera);
        if (!(pub instanceof RemoteTrackPublication)) continue;
        const id = p.identity;
        if (set.has(id)) {
          // 이미 dwell 처리된 사용자는 subscribe 유지, 새 dwell 시작 안 함
          if (subscribedByDwellRef.current.has(id)) continue;
          // 신규 진입이고 dwell timer 없으면 새 timer 시작
          if (!dwellTimersRef.current.has(id)) {
            toAddLoading.push(id);
            const timer = setTimeout(() => {
              if (visibleIdsRef.current.has(id)) {
                try { pub.setSubscribed(true); } catch {}
                subscribedByDwellRef.current.add(id);
              }
              dwellTimersRef.current.delete(id);
              setLoadingIds((prev) => {
                if (!prev.has(id)) return prev;
                const next = new Set(prev);
                next.delete(id);
                return next;
              });
            }, DWELL_MS);
            dwellTimersRef.current.set(id, timer);
          }
        } else {
          // not visible — dwell timer 즉시 clear, unsubscribe, loading 제거, dwell mark 해제
          const timer = dwellTimersRef.current.get(id);
          if (timer) {
            clearTimeout(timer);
            dwellTimersRef.current.delete(id);
            toRemoveLoading.push(id);
          }
          if (subscribedByDwellRef.current.has(id)) {
            subscribedByDwellRef.current.delete(id);
            try { pub.setSubscribed(false); } catch {}
          }
        }
      }
      if (toAddLoading.length > 0 || toRemoveLoading.length > 0) {
        setLoadingIds((prev) => {
          const next = new Set(prev);
          for (const id of toAddLoading) next.add(id);
          for (const id of toRemoveLoading) next.delete(id);
          return next;
        });
      }
    }, 250);
    return () => clearTimeout(t);
  }, [remoteParticipants, visibleIdsKey]);

  // unmount 시 모든 dwell timer cleanup
  useEffect(() => {
    return () => {
      for (const t of dwellTimersRef.current.values()) clearTimeout(t);
      dwellTimersRef.current.clear();
    };
  }, []);

  const localCamPub = localParticipant?.getTrackPublication(Track.Source.Camera);

  // Build "전체" tab member list ordered by role group then self-first within group
  const allTabRows = useMemo(() => {
    const localId = localParticipant?.identity;
    // Combine local + remote into a uniform shape
    type Row = {
      identity: string;
      name: string;
      member: MemberRecord | undefined;
      isSelf: boolean;
      participant: LocalParticipant | RemoteParticipant;
    };

    const rows: Row[] = [];
    if (localParticipant) {
      rows.push({
        identity: localParticipant.identity,
        name: localParticipant.name ?? '나',
        member: memberMap.get(localParticipant.identity),
        isSelf: true,
        participant: localParticipant,
      });
    }
    for (const p of remoteParticipants) {
      rows.push({
        identity: p.identity,
        name: p.name ?? p.identity,
        member: memberMap.get(p.identity),
        isSelf: false,
        participant: p,
      });
    }

    // Determine role for grouping: use member record role (UPPERCASE) first, fall back to meta loungeRole (uppercase)
    function resolveRole(row: Row): string {
      if (row.member?.role) return row.member.role;
      const meta = parseMeta(row.participant.metadata);
      return meta.loungeRole ? meta.loungeRole.toUpperCase() : 'STUDENT';
    }

    // Group by role
    const grouped: Record<string, Row[]> = {};
    for (const row of rows) {
      const role = resolveRole(row);
      if (!grouped[role]) grouped[role] = [];
      grouped[role].push(row);
    }

    // Within each group, self first
    for (const role of Object.keys(grouped)) {
      grouped[role]?.sort((a, b) => {
        if (a.isSelf && !b.isSelf) return -1;
        if (!a.isSelf && b.isSelf) return 1;
        return 0;
      });
    }

    const sortedRoles = sortRoleKeysByOrder(Object.keys(grouped), ROLE_ORDER);

    return { grouped, sortedRoles, resolveRole, localId };
  }, [localParticipant, remoteParticipants, memberMap]);

  return (
    <aside className="flex h-full w-72 flex-col overflow-hidden border-l border-[#202225] bg-[#2a2c33]">
      {/* Tab switcher */}
      <div className="flex border-b border-[#202225]">
        {(['nearby', 'all'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setView(t)}
            className={`flex-1 py-2 text-xs font-medium transition-colors ${
              view === t
                ? 'border-b-2 border-orange-500 text-white'
                : 'border-b-2 border-transparent text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t === 'nearby' ? '근접' : '전체'}
          </button>
        ))}
      </div>

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2">
        {view === 'nearby' ? (
          <>
            {/* Self tile — always pinned at top of 근접 tab.
                shrink-0 — flex 부모(overflow-y-auto)에서 근접 사용자 다수일 때 본인 영역이 0까지 줄어들지 않도록. */}
            <div className="shrink-0 text-[10px] uppercase tracking-wide text-zinc-500">나</div>
            {localParticipant && localCamPub ? (
              <div className="aspect-video shrink-0 overflow-hidden rounded-lg bg-zinc-900">
                <ParticipantTile
                  trackRef={{ participant: localParticipant, publication: localCamPub, source: Track.Source.Camera }}
                />
              </div>
            ) : (
              <div className="flex aspect-video shrink-0 items-center justify-center rounded-lg bg-zinc-900 text-xs text-zinc-500">
                내 카메라 (꺼짐)
              </div>
            )}

            <div className="shrink-0 text-[10px] uppercase tracking-wide text-zinc-500">
              근접 사용자 ({sorted.length}/{cap})
            </div>
            {sorted.map(({ participant }) => {
              const pub = participant.getTrackPublication(Track.Source.Camera);
              const cameraOn = pub !== undefined && !pub.isMuted;
              const member = memberMap.get(participant.identity);
              const displayName = member?.name ?? participant.name ?? participant.identity;
              const handleClick = onMemberOpenProfile
                ? (e: React.MouseEvent) => onMemberOpenProfile(participant.identity, displayName, member?.role ?? 'STUDENT', member?.avatarUrl ?? null, e)
                : undefined;
              const isLoading = loadingIds.has(participant.identity);

              if (cameraOn && pub && isLoading) {
                // dwell 중 — skeleton (spinner + 이름)
                return (
                  <button
                    type="button"
                    key={participant.identity}
                    onClick={handleClick}
                    className="relative flex aspect-video w-full shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-900"
                  >
                    <div className="flex flex-col items-center gap-1.5 text-zinc-500">
                      <Loader2 size={18} className="animate-spin" />
                      <span className="text-[10px]">연결 중…</span>
                    </div>
                    <div className="absolute bottom-1 left-1 right-1 truncate rounded bg-black/40 px-1.5 py-0.5 text-[11px] text-zinc-300">
                      {displayName}
                    </div>
                  </button>
                );
              }

              if (cameraOn && pub) {
                return (
                  <button
                    type="button"
                    key={participant.identity}
                    onClick={handleClick}
                    className="aspect-video shrink-0 overflow-hidden rounded-lg bg-zinc-900 text-left w-full"
                  >
                    <ParticipantTile trackRef={{ participant, publication: pub, source: Track.Source.Camera }} />
                  </button>
                );
              }

              return (
                <button
                  type="button"
                  key={participant.identity}
                  onClick={handleClick}
                  className="flex aspect-video w-full shrink-0 flex-col items-center justify-center gap-2 rounded-lg bg-zinc-900 text-xs text-zinc-400"
                >
                  <AvatarWithStatus
                    userId={participant.identity}
                    name={displayName}
                    avatarUrl={member?.avatarUrl ?? null}
                    status="online"
                    size="md"
                  />
                  <span className="truncate max-w-full px-2">{displayName}</span>
                </button>
              );
            })}
            {sorted.length === 0 && (
              <div className="shrink-0 text-xs text-zinc-500">청취 범위 안에 사용자가 없습니다</div>
            )}
          </>
        ) : (
          /* 전체 tab — chat MemberPanel UI 차용 */
          <div className="px-0 py-1">
            {allTabRows.sortedRoles.length === 0 && (
              <div className="text-xs text-zinc-500">라운지에 입장한 사용자가 없습니다</div>
            )}
            {allTabRows.sortedRoles.map((role) => {
              const rowsInGroup = allTabRows.grouped[role] ?? [];
              const roleLabel = ROLE_LABELS[role as ClassRole] ?? role;
              return (
                <div key={role} className="mb-3">
                  <div className="flex items-center gap-1 px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    <span>{roleLabel} — {rowsInGroup.length}</span>
                  </div>
                  {rowsInGroup.map((row) => {
                    const isSpeaking = speakingSet.has(row.identity);
                    const memberRole = row.member?.role ?? allTabRows.resolveRole(row);
                    const canTeleport = isPowerUser && !row.isSelf && !!onTeleportToUser;
                    return (
                      <LoungeMemberRow
                        key={row.identity}
                        identity={row.identity}
                        name={row.name}
                        avatarUrl={row.member?.avatarUrl ?? null}
                        role={memberRole}
                        statusMessage={row.member?.statusMessage ?? null}
                        statusEmoji={row.member?.statusEmoji ?? null}
                        isSelf={row.isSelf}
                        isSpeaking={isSpeaking}
                        canTeleport={canTeleport}
                        onTeleport={onTeleportToUser}
                        onOpenProfile={
                          onMemberOpenProfile
                            ? (e) => onMemberOpenProfile(row.identity, row.name, memberRole, row.member?.avatarUrl ?? null, e)
                            : undefined
                        }
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}

interface LoungeMemberRowProps {
  identity: string;
  name: string;
  avatarUrl: string | null;
  role: string;
  statusMessage: string | null;
  statusEmoji: string | null;
  isSelf: boolean;
  isSpeaking: boolean;
  canTeleport: boolean;
  onTeleport: ((identity: string) => void) | undefined;
  onOpenProfile?: (e: React.MouseEvent) => void;
}

function LoungeMemberRow({
  identity,
  name,
  avatarUrl,
  role,
  statusMessage,
  statusEmoji,
  isSelf,
  isSpeaking,
  canTeleport,
  onTeleport,
  onOpenProfile,
}: LoungeMemberRowProps) {
  return (
    <div
      className={`group flex items-center gap-2 rounded px-1 py-1 hover:bg-zinc-800/60 ${onOpenProfile ? 'cursor-pointer' : 'cursor-default'}`}
      onClick={onOpenProfile}
      role={onOpenProfile ? 'button' : undefined}
      tabIndex={onOpenProfile ? 0 : undefined}
      onKeyDown={onOpenProfile ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenProfile(e as unknown as React.MouseEvent); } } : undefined}
    >
      <AvatarWithStatus
        userId={identity}
        name={name}
        avatarUrl={avatarUrl}
        status="online"
        size="sm"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1">
          <span className={`truncate text-[13px] ${getMemberRoleNameColorClass(role)}`}>
            {name}
          </span>
          {isSelf && <span className="text-[9px] text-zinc-600">(나)</span>}
          {isSpeaking && (
            <Mic size={10} className="shrink-0 text-green-400" aria-label="말하는 중" />
          )}
        </div>
        {statusMessage && (
          <div className="truncate text-[10px] text-zinc-600">
            {statusEmoji && <span className="mr-0.5">{statusEmoji}</span>}
            {statusMessage}
          </div>
        )}
      </div>
      {canTeleport && (
        <button
          onClick={(e) => { e.stopPropagation(); onTeleport?.(identity); }}
          title="이 사용자 위치로 텔레포트"
          className="hidden rounded p-0.5 text-zinc-600 hover:bg-zinc-700 hover:text-orange-400 group-hover:block"
        >
          <Crosshair size={12} />
        </button>
      )}
    </div>
  );
}
