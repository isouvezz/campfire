'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { UserProfilePopup } from '@/components/ui/UserProfilePopup';
import { useToast } from '@/components/ui/Toast';
import { LiveKitRoom, RoomAudioRenderer, useLocalParticipant, useRemoteParticipants } from '@livekit/components-react';
import { Track, VideoPresets } from 'livekit-client';
import { LoungeViewport } from './LoungeViewport';
import { NearbyVideoPanel } from './NearbyVideoPanel';
import { LoungeControlBar } from './LoungeControlBar';
import { LoungeBirdseyeGrid } from './LoungeBirdseyeGrid';
import { LoungeDPad } from './LoungeDPad';
import { LoungePiP } from './LoungePiP';
import { LoungeChatInput } from './LoungeChatInput';
import { LoungeChatLog } from './LoungeChatLog';
import { PositionSyncController } from '../controllers/PositionSyncController';
import { SpatialAudioController } from '../controllers/SpatialAudioController';
import { MyCharacterController } from '../controllers/MyCharacterController';
import { useTrackPositions } from '../controllers/useTrackPositions';
import { useLoungeProfile } from '../hooks/useLoungeProfile';
import type { RemotePositions } from '../controllers/RemoteCharactersController';
import type { Vec2 } from '../lib/geometry';
import { randomSpawnInBounds, clampToWalkable } from '../lib/geometry';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { AnimationState } from '../lib/animation-state';
import type { LoungeChatMessage } from '../lib/lounge-chat';
import { isPowerUserLounge } from '../lib/role-utils';
import { RoomCameraSync } from '@/features/camera/components/RoomCameraSync';

const CHAT_MESSAGES_CAP = 200;

interface AreaListenBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface JoinLeaveNotification {
  id: string;
  type: 'join' | 'leave';
  name: string;
  expiresAt: number;
}

interface Props {
  token: string;
  serverUrl: string;
  onLeave: () => void;
  initialCharacter?: string;
  initialColorHue?: number;
  /** T5: classId used to fetch map config (mapPreset, mapCustom) */
  classId?: string;
  /** Controls rendering mode: 'full' shows the full room UI, 'pip' hides viewport+controls but keeps audio+position running */
  mode?: 'full' | 'pip';
  /** Called when the user clicks the PiP pill to return to the lounge tab */
  onExpand?: () => void;
  /** Navigate to chat tab and open a DM channel with the target user */
  onNavigateDm?: (targetUserId: string) => Promise<void> | void;
}

export function LoungeRoom({ token, serverUrl, onLeave, initialCharacter = 'doux', initialColorHue = 0, classId, mode = 'full', onExpand, onNavigateDm }: Props) {
  // C2 cleanup 제거 (2026-05-13): unmount 시 onLeave 자동 호출은 React tree 재구성 (RSC fetch 후
  // 일시적 LoungeRoom 재마운트) 발생 시 사용자가 의도치 않게 라운지에서 나가지는 버그를 유발.
  // disconnect 추적은 LiveKitRoom의 onDisconnected에만 의존 — 사용자가 명시적으로 leave 또는
  // 진짜 connection 끊김 시에만 onLeave 호출.

  const isMobileEnv = typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches;

  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      audio={true}
      video={!isMobileEnv}
      options={{
        publishDefaults: {
          simulcast: true,
          videoEncoding: { maxBitrate: 500_000, maxFramerate: 24 },
          videoSimulcastLayers: [VideoPresets.h180, VideoPresets.h360],
        },
        // adaptiveStream + dynacast OFF (라운지 birdseye 정상 동작 필수).
        // 이전에 cascade 원인을 dynacast OFF로 오진단해 ON으로 바꿨었음. 실제 cascade 원인은
        // (1) LoungeBirdseyeGrid의 50× setSubscribed burst → 50ms stagger로 해결,
        // (2) birdseye에서 PositionSync/SpatialAudio 등 controller state cascade → unmount로 해결.
        // adaptiveStream ON은 birdseye의 작은 grid tile(7열×aspect-video ≈ 100×60px)을
        // "안 보이는 크기"로 판단해 publisher에게 layer auto-disable 요청 → 영구 검은 화면 직접 원인.
        // dynacast ON은 nobody-subscribe layer 정지로 cold-start 가중. 둘 다 OFF가 안전.
        // 평상시 대역 부담은 NearbyVideoPanel의 spatial subscribe 정책으로 이미 보장.
        adaptiveStream: false,
        dynacast: false,
      }}
      className="relative flex h-full flex-col"
    >
      {/* 라운지는 상시 카메라 공간이라 기존 자동 ON 유지(강의/화상만 입장 시 OFF) */}
      <RoomCameraSync privacyDefaultOff={false} />
      <LoungeRoomBody
        onLeave={onLeave}
        initialCharacter={initialCharacter}
        initialColorHue={initialColorHue}
        classId={classId}
        mode={mode}
        onExpand={onExpand}
        onNavigateDm={onNavigateDm}
      />
    </LiveKitRoom>
  );
}

function parseMetaRole(metadata: string | undefined): string {
  if (!metadata) return 'student';
  try {
    const m = JSON.parse(metadata) as { loungeRole?: string };
    return m.loungeRole ?? 'student';
  } catch {
    return 'student';
  }
}

interface ClassMapData {
  loungeMapPreset?: string;
  loungeMapCustom?: string | null;
}

function LoungeRoomBody({
  onLeave,
  initialCharacter,
  initialColorHue,
  classId,
  mode = 'full',
  onExpand,
  onNavigateDm,
}: {
  onLeave: () => void;
  initialCharacter: string;
  initialColorHue: number;
  classId?: string;
  mode?: 'full' | 'pip';
  onExpand?: () => void;
  onNavigateDm?: (targetUserId: string) => Promise<void> | void;
}) {
  // T5: fetch map config from class data
  const [classMapData, setClassMapData] = useState<ClassMapData>({});
  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}`)
      .then((r) => r.json())
      .then((j: { data?: ClassMapData }) => {
        if (!cancelled && j.data) {
          setClassMapData({ loungeMapPreset: j.data.loungeMapPreset, loungeMapCustom: j.data.loungeMapCustom });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);
  const mapPreset = classMapData.loungeMapPreset;
  const mapCustom = classMapData.loungeMapCustom;
  const { localParticipant } = useLocalParticipant();

  // T2: derive loungeRole from local participant metadata
  const loungeRole = parseMetaRole(localParticipant?.metadata);

  const [myPosition, setMyPosition] = useState<Vec2>(() =>
    randomSpawnInBounds(SPATIAL_DEFAULTS.walkableBounds),
  );
  const [remotePositions, setRemotePositions] = useState<RemotePositions>(new Map());
  const [myAnimation, setMyAnimation] = useState<AnimationState>('idle_right');
  const [walkTarget, setWalkTarget] = useState<Vec2 | null>(null);
  const [remoteAnimations, setRemoteAnimations] = useState<Map<string, AnimationState>>(new Map());
  const [inputs, setInputs] = useState({ dx: 0, dy: 0 });
  const [megaphone, setMegaphone] = useState(false);
  const [birdseye, setBirdseye] = useState(false);
  const [remoteMegaphones, setRemoteMegaphones] = useState<Map<string, boolean>>(new Map());
  // T3
  const [zoomedOut, setZoomedOut] = useState(false);
  // T4
  const [areaListenMode, setAreaListenMode] = useState(false);
  const [areaListenBox, setAreaListenBox] = useState<AreaListenBox | null>(null);

  const { profile, setProfile, isSaving } = useLoungeProfile({ character: initialCharacter, colorHue: initialColorHue });

  // F2: ephemeral chat state (declared early — referenced in keyboard useEffect below)
  const [chatInputOpen, setChatInputOpen] = useState(false);
  const [chatBubbles, setChatBubbles] = useState<Map<string, { text: string; expiresAt: number }>>(new Map());
  // Persistent chat messages for log box
  const [chatMessages, setChatMessages] = useState<LoungeChatMessage[]>([]);
  // pending DataChannel broadcast: { message, localId }
  const [pendingChatBroadcast, setPendingChatBroadcast] = useState<{ message: LoungeChatMessage; localId: string } | null>(null);
  // pending delete broadcast: message id
  const [pendingChatDelete, setPendingChatDelete] = useState<string | null>(null);
  const lastSendAtRef = useRef(0);

  // P4: join/leave notifications
  // 입장 직후 3초간은 grace period — 첫 useEffect는 connect 전(빈 array)이라 init만 하면
  // connect 후 도착하는 N명을 모두 새 join으로 오인. grace 동안 들어오는 참가자는 prev에 누적.
  const [joinLeaveNotifications, setJoinLeaveNotifications] = useState<JoinLeaveNotification[]>([]);
  const remoteParticipants = useRemoteParticipants({});
  const prevIdentitiesRef = useRef<Set<string>>(new Set());
  const mountedAtRef = useRef(Date.now());
  const GRACE_MS = 3000;
  const MAX_VISIBLE_NOTIFS = 5;

  useEffect(() => {
    const currentIdentities = new Set(remoteParticipants.map((p) => p.identity));
    // grace period: 알림 발생 X, prev 누적만
    if (Date.now() - mountedAtRef.current < GRACE_MS) {
      prevIdentitiesRef.current = currentIdentities;
      return;
    }
    const prev = prevIdentitiesRef.current;
    const localId = (localParticipant as { identity?: string })?.identity ?? '';
    const now = Date.now();
    const newNotifs: JoinLeaveNotification[] = [];
    for (const p of remoteParticipants) {
      if (!prev.has(p.identity) && p.identity !== localId) {
        newNotifs.push({ id: `${p.identity}-join-${now}`, type: 'join', name: p.name ?? p.identity, expiresAt: now + 5000 });
      }
    }
    for (const identity of prev) {
      if (!currentIdentities.has(identity) && identity !== localId) {
        const name = identity;
        newNotifs.push({ id: `${identity}-leave-${now}`, type: 'leave', name, expiresAt: now + 5000 });
      }
    }
    if (newNotifs.length > 0) {
      // overflow 방지: 누적 cap, 가장 최근 N개만 유지
      setJoinLeaveNotifications((prev) => [...prev, ...newNotifs].slice(-MAX_VISIBLE_NOTIFS));
    }
    prevIdentitiesRef.current = currentIdentities;
  }, [remoteParticipants]); // intentionally: only re-run on participant list change; localParticipant is stable

  // Auto-expire join/leave notifications every second
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setJoinLeaveNotifications((prev) => prev.filter((n) => n.expiresAt > now));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // Keyboard input — disabled while chat input is open or any input has focus
  useEffect(() => {
    const keys = new Set<string>();
    function isTypingTarget() {
      const el = document.activeElement;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement).isContentEditable === true;
    }
    function update() {
      if (chatInputOpen || isTypingTarget()) {
        setInputs({ dx: 0, dy: 0 });
        return;
      }
      let dx = 0, dy = 0;
      if (keys.has('ArrowLeft') || keys.has('a') || keys.has('A')) dx -= 1;
      if (keys.has('ArrowRight') || keys.has('d') || keys.has('D')) dx += 1;
      if (keys.has('ArrowUp') || keys.has('w') || keys.has('W')) dy -= 1;
      if (keys.has('ArrowDown') || keys.has('s') || keys.has('S')) dy += 1;
      setInputs({ dx, dy });
    }
    function down(e: KeyboardEvent) {
      if (chatInputOpen || isTypingTarget()) return;
      keys.add(e.key);
      update();
    }
    function up(e: KeyboardEvent) { keys.delete(e.key); update(); }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [chatInputOpen]);

  // F2: Enter key to open chat input (only in full mode, not when input already open, not when focused on an input)
  useEffect(() => {
    if (mode !== 'full') return;
    function handleEnter(e: KeyboardEvent) {
      if (chatInputOpen) return;
      if (e.key !== 'Enter') return;
      if (e.shiftKey || e.ctrlKey || e.metaKey) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable)
      ) return;
      e.preventDefault();
      setChatInputOpen(true);
    }
    window.addEventListener('keydown', handleEnter);
    return () => window.removeEventListener('keydown', handleEnter);
  }, [mode, chatInputOpen]);

  const audioContext = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const ACtor =
      window.AudioContext ||
      (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    return ACtor ? new ACtor() : null;
  }, []);

  useEffect(() => {
    return () => { audioContext?.close().catch(() => {}); };
  }, [audioContext]);

  // I1: resume AudioContext on first user gesture (browsers auto-suspend until interaction)
  useEffect(() => {
    if (!audioContext) return;
    function resume() {
      audioContext?.resume().catch(() => {});
      window.removeEventListener('keydown', resume);
      window.removeEventListener('pointerdown', resume);
    }
    window.addEventListener('keydown', resume, { once: false });
    window.addEventListener('pointerdown', resume, { once: false });
    return () => {
      window.removeEventListener('keydown', resume);
      window.removeEventListener('pointerdown', resume);
    };
  }, [audioContext]);

  const isMobile = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches,
    [],
  );

  // Mobile NearbyVideoPanel sheet state
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  const audioTrackPositions = useTrackPositions(remotePositions, Track.Source.Microphone);

  const handleDPadInput = useCallback((dx: number, dy: number) => {
    setInputs({ dx, dy });
  }, []);

  // F3: fire-and-forget audit log — 실패해도 UX 무방
  const postLoungeAudit = useCallback((action: string, metadata?: Record<string, unknown>) => {
    if (!classId) return;
    fetch(`/api/v1/classes/${classId}/lounge-audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, metadata }),
    }).catch(() => {});
  }, [classId]);

  // T2 → walk: canvas 클릭 시 목표 좌표까지 점진적 이동 (모든 권한 동일)
  // audit log는 권한자만 — 학생의 일반 walk는 noise.
  const walkTo = useCallback((pos: Vec2) => {
    const from = myPosition;
    const next = clampToWalkable(pos, SPATIAL_DEFAULTS.walkableBounds);
    setWalkTarget(next);
    if (isPowerUserLounge(loungeRole)) {
      postLoungeAudit('LOUNGE_WALK_SELF', { from: { x: from.x, y: from.y }, to: { x: next.x, y: next.y } });
    }
  }, [myPosition, postLoungeAudit, loungeRole]);

  // T2 → walk: 다른 참가자 위치로 점진적 이동 (NearbyVideoPanel 전체 탭 — 권한자 전용)
  const walkToUser = useCallback((identity: string) => {
    const pos = remotePositions.get(identity);
    if (pos) {
      const next = clampToWalkable({ x: pos.x, y: pos.y }, SPATIAL_DEFAULTS.walkableBounds);
      setWalkTarget(next);
      postLoungeAudit('LOUNGE_WALK_TO_USER', { targetUserId: identity, to: { x: next.x, y: next.y } });
    }
  }, [remotePositions, postLoungeAudit]);

  const clearWalkTarget = useCallback(() => {
    setWalkTarget(null);
  }, []);

  // Auto-expire chat bubbles every second
  useEffect(() => {
    const id = setInterval(() => {
      setChatBubbles((prev) => {
        const now = Date.now();
        let changed = false;
        const next = new Map(prev);
        for (const [key, val] of next) {
          if (val.expiresAt < now) {
            next.delete(key);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  // T4: area listen drag complete
  const handleAreaListenSelected = useCallback((box: AreaListenBox) => {
    setAreaListenBox(box);
  }, []);

  // T4: toggle area listen, clear box when turning OFF
  const handleAreaListenToggle = useCallback(() => {
    setAreaListenMode((v) => {
      if (v) {
        setAreaListenBox(null);
        postLoungeAudit('LOUNGE_AREA_LISTEN_END');
      } else {
        postLoungeAudit('LOUNGE_AREA_LISTEN_START');
      }
      return !v;
    });
  }, [postLoungeAudit]);

  // Derive local user info from participant metadata
  const localUserId = (localParticipant as { identity?: string })?.identity ?? '';

  // Profile popup state for NearbyVideoPanel member clicks
  const [profilePopup, setProfilePopup] = useState<{
    userId: string;
    userName: string;
    userAvatarUrl: string | null;
    userRole: string;
    position: { x: number; y: number };
  } | null>(null);

  const { toast } = useToast();

  const handleMemberOpenProfile = useCallback(
    (uid: string, name: string, role: string, avatarUrl: string | null, e: React.MouseEvent) => {
      setProfilePopup({ userId: uid, userName: name, userAvatarUrl: avatarUrl, userRole: role, position: { x: e.clientX, y: e.clientY } });
    },
    [],
  );

  const handleSendDmFromLounge = useCallback(
    async (targetUserId: string) => {
      if (onNavigateDm) {
        await onNavigateDm(targetUserId);
      } else {
        toast('DM은 채팅 탭에서 사용할 수 있습니다', 'info');
      }
      setProfilePopup(null);
    },
    [onNavigateDm, toast],
  );

  const handleMentionFromLounge = useCallback(
    (_userName: string) => {
      toast('멘션은 채팅 탭에서 사용할 수 있습니다', 'info');
      setProfilePopup(null);
    },
    [toast],
  );

  const localUserName = useMemo(() => {
    if (!localParticipant?.metadata) return localUserId;
    try {
      const m = JSON.parse(localParticipant.metadata) as { loungeName?: string };
      return m.loungeName ?? localUserId;
    } catch { return localUserId; }
  }, [localParticipant, localUserId]);

  // F2: send chat — optimistic add to log + POST + then DataChannel broadcast
  const handleSendChat = useCallback(async (text: string) => {
    const now = Date.now();
    if (now - lastSendAtRef.current < 500) return;
    lastSendAtRef.current = now;
    const trimmed = text.trim().slice(0, 100);
    if (!trimmed) return;
    setChatInputOpen(false);

    // Optimistic local bubble
    if (localParticipant) {
      setChatBubbles((prev) => new Map(prev).set(localParticipant.identity, { text: trimmed, expiresAt: now + 5000 }));
    }

    const tempId = `temp-${crypto.randomUUID()}`;
    const optimistic: LoungeChatMessage = {
      id: tempId,
      userId: localUserId,
      userName: localUserName,
      userRole: loungeRole.toUpperCase(),
      text: trimmed,
      createdAt: new Date().toISOString(),
    };
    // Add optimistic message
    setChatMessages((prev) => {
      const next = [...prev, optimistic];
      return next.length > CHAT_MESSAGES_CAP ? next.slice(next.length - CHAT_MESSAGES_CAP) : next;
    });

    if (!classId) return;

    try {
      const res = await fetch(`/api/v1/classes/${classId}/lounge-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      if (!res.ok) throw new Error('post failed');
      const json = await res.json() as { data: LoungeChatMessage };
      const confirmed = json.data;
      // Replace optimistic with confirmed
      setChatMessages((prev) => prev.map((m) => m.id === tempId ? confirmed : m));
      // Broadcast via DataChannel
      setPendingChatBroadcast({ message: confirmed, localId: tempId });
    } catch {
      // Remove failed optimistic
      setChatMessages((prev) => prev.filter((m) => m.id !== tempId));
    }
  }, [localParticipant, localUserId, localUserName, loungeRole, classId]);

  // F2: called by PositionSyncController when a remote lounge:chat arrives
  const handleRemoteChatMessage = useCallback((message: LoungeChatMessage) => {
    setChatBubbles((prev) => new Map(prev).set(message.userId, { text: message.text, expiresAt: Date.now() + 5000 }));
    setChatMessages((prev) => {
      // C1: dedup — LiveKit normally skips echo to sender, but guard explicitly
      if (prev.some((m) => m.id === message.id)) return prev;
      const next = [...prev, message];
      if (next.length > CHAT_MESSAGES_CAP) next.shift();
      return next;
    });
  }, []);

  // Called by PositionSyncController when a remote lounge:chat-delete arrives
  // F2c: 권한자(senderIsPower) 또는 메시지 본인(senderIdentity === message.userId)만 삭제 수행
  const handleRemoteChatDelete = useCallback((id: string, senderIdentity: string, senderIsPower: boolean) => {
    setChatMessages((prev) => {
      const target = prev.find((m) => m.id === id);
      if (!target) return prev;
      const isOwner = target.userId === senderIdentity;
      if (!isOwner && !senderIsPower) return prev; // 권한 없음 — 무시
      return prev.filter((m) => m.id !== id);
    });
  }, []);

  // Called by LoungeChatLog when user clicks X — optimistic remove (I5)
  const handleDeleteMessage = useCallback(async (id: string) => {
    if (!classId) return;
    // Optimistic: remove immediately to prevent double-click
    let removed: LoungeChatMessage | undefined;
    setChatMessages((prev) => {
      removed = prev.find((m) => m.id === id);
      return prev.filter((m) => m.id !== id);
    });
    try {
      const res = await fetch(`/api/v1/classes/${classId}/lounge-chat/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('delete failed');
      // Broadcast delete to peers
      setPendingChatDelete(id);
    } catch {
      // Restore on failure
      if (removed) {
        setChatMessages((prev) => [...prev, removed!].sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      }
    }
  }, [classId]);

  // Fetch initial messages on entry
  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    fetch(`/api/v1/classes/${classId}/lounge-chat?limit=50`)
      .then((r) => r.json())
      .then((j: { data?: { messages: LoungeChatMessage[] } }) => {
        if (cancelled || !j.data) return;
        // Messages returned desc, reverse to asc for display
        setChatMessages([...j.data.messages].reverse());
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  return (
    <div className="flex h-full flex-col">
      {/* PiP mode: hide main UI but render LoungePiP (강의 PIP와 동일 구조) — controllers 살아있어 audio+position 유지 */}
      {mode === 'pip' ? (
        <>
          <LoungePiP
            onExpand={onExpand ?? (() => {})}
            onLeave={onLeave}
            myPosition={myPosition}
            remotePositions={remotePositions}
            myAnimation={myAnimation}
            remoteAnimations={remoteAnimations}
            loungeRole={loungeRole}
            mapPreset={mapPreset}
            mapCustom={mapCustom}
            chatBubbles={chatBubbles}
            megaphoneOn={megaphone}
            remoteMegaphones={remoteMegaphones}
          />
        </>
      ) : (
        <>
          {birdseye ? (
            <div className="flex-1 overflow-hidden">
              <LoungeBirdseyeGrid />
            </div>
          ) : (
            <div className="flex flex-1 overflow-hidden">
              <div className="relative flex-1">
                <LoungeViewport
                  myPosition={myPosition}
                  remotePositions={remotePositions}
                  myAnimation={myAnimation}
                  remoteAnimations={remoteAnimations}
                  megaphoneOn={megaphone}
                  remoteMegaphones={remoteMegaphones}
                  loungeRole={loungeRole}
                  onTeleport={walkTo}
                  zoomedOut={zoomedOut}
                  areaListenMode={areaListenMode}
                  onAreaListenSelected={handleAreaListenSelected}
                  mapPreset={mapPreset}
                  mapCustom={mapCustom}
                  chatBubbles={chatBubbles}
                />
                {/* P3: 메가폰 + 영역청취 동시 활성 banner (spec §10, §13.6) */}
                {mode === 'full' && megaphone && areaListenBox !== null && (
                  <div className="absolute top-0 left-1/2 -translate-x-1/2 z-30 mt-2 rounded-full bg-amber-500/90 px-4 py-1 text-xs font-medium text-zinc-900 shadow-lg">
                    강사 모드 활성 — spatial 청취 일시 중단
                  </div>
                )}
                {chatInputOpen && (
                  <LoungeChatInput
                    onSend={(text) => { handleSendChat(text).catch(() => {}); }}
                    onClose={() => setChatInputOpen(false)}
                  />
                )}
                {classId && (
                  <LoungeChatLog
                    classId={classId}
                    messages={chatMessages}
                    currentUserId={localUserId}
                    loungeRole={loungeRole}
                    onDelete={handleDeleteMessage}
                  />
                )}
                {/* P4: 입장/퇴장 알림 — full 모드에서만 표시 */}
                {mode === 'full' && joinLeaveNotifications.length > 0 && (
                  <div className="absolute top-3 left-4 z-20 space-y-1 pointer-events-none">
                    {joinLeaveNotifications.map((n) => (
                      <div key={n.id} className="flex items-center gap-2 rounded-full bg-black/60 px-3 py-1.5 text-xs text-foreground">
                        <span>{n.type === 'join' ? '🟢' : '🔴'}</span>
                        <span>{n.name}{n.type === 'join' ? '(이)가 입장했습니다' : '(이)가 떠났습니다'}</span>
                      </div>
                    ))}
                  </div>
                )}
                {isMobile && (
                  <div className="absolute bottom-4 left-4 z-10">
                    <LoungeDPad onInput={handleDPadInput} />
                  </div>
                )}
                {/* Mobile: collapsed participants pill */}
                {isMobile && !mobilePanelOpen && (
                  <button
                    onClick={() => setMobilePanelOpen(true)}
                    className="absolute bottom-4 right-4 z-20 rounded-full bg-[#2a2c33]/90 px-3 py-1.5 text-xs font-medium text-zinc-200 shadow-lg border border-[#202225]"
                  >
                    참가자
                  </button>
                )}
                {/* Mobile: bottom sheet panel */}
                {isMobile && mobilePanelOpen && (
                  <div className="absolute inset-x-0 bottom-12 z-30 h-[55vh] overflow-hidden rounded-t-xl bg-[#2a2c33] border-t border-[#202225] flex flex-col">
                    <button
                      onClick={() => setMobilePanelOpen(false)}
                      className="flex w-full items-center justify-center py-2 text-zinc-500 hover:text-zinc-300"
                      aria-label="패널 닫기"
                    >
                      <span className="h-1 w-10 rounded-full bg-zinc-600" />
                    </button>
                    <div className="flex-1 overflow-hidden">
                      <NearbyVideoPanel
                        myPosition={myPosition}
                        remotePositions={remotePositions}
                        isMobile={true}
                        megaphoneOn={remoteMegaphones}
                        loungeRole={loungeRole}
                        classId={classId}
                        onTeleportToUser={walkToUser}
                        onMemberOpenProfile={handleMemberOpenProfile}
                      />
                    </div>
                  </div>
                )}
              </div>
              {!isMobile && (
                <NearbyVideoPanel
                  myPosition={myPosition}
                  remotePositions={remotePositions}
                  isMobile={false}
                  megaphoneOn={remoteMegaphones}
                  loungeRole={loungeRole}
                  classId={classId}
                  onTeleportToUser={walkToUser}
                  onMemberOpenProfile={handleMemberOpenProfile}
                />
              )}
            </div>
          )}
          <LoungeControlBar
            onLeave={onLeave}
            loungeRole={undefined /* resolved inside via useLocalParticipant */}
            profile={profile}
            onProfileSave={async (p) => { await setProfile(p); }}
            isSavingProfile={isSaving}
            megaphone={megaphone}
            onMegaphoneToggle={() => {
              setMegaphone((v) => {
                postLoungeAudit(v ? 'LOUNGE_MEGAPHONE_OFF' : 'LOUNGE_MEGAPHONE_ON');
                return !v;
              });
            }}
            birdseye={birdseye}
            onBirdseyeToggle={() => setBirdseye((v) => !v)}
            zoomedOut={zoomedOut}
            onZoomOutToggle={() => setZoomedOut((v) => !v)}
            areaListenMode={areaListenMode}
            onAreaListenToggle={handleAreaListenToggle}
          />
        </>
      )}
      {/* Controllers: 평소엔 PIP 모드에서도 유지(audio + position broadcast 지속).
          단, birdseye(조감모드)에선 라운지 이벤트·사운드·이동 broadcast를 모두 일시 중지하고
          순수 video grid 시청 모드로 전환 — 강의 grid와 동일한 부담 프로파일. */}
      {!birdseye && (
        <>
          <MyCharacterController
            inputs={inputs}
            myPosition={myPosition}
            setMyPosition={setMyPosition}
            setMyAnimation={setMyAnimation}
            enabled={mode === 'full'}
            walkTarget={walkTarget}
            clearWalkTarget={clearWalkTarget}
          />
          <PositionSyncController
            myPosition={myPosition}
            myAnimation={myAnimation}
            setRemotePositions={setRemotePositions}
            setRemoteAnimations={setRemoteAnimations}
            megaphoneOn={megaphone}
            setRemoteMegaphones={setRemoteMegaphones}
            onRemoteChatMessage={handleRemoteChatMessage}
            onRemoteChatDelete={handleRemoteChatDelete}
            classId={classId}
          />
          <LoungeChatBroadcaster
            pendingBroadcast={pendingChatBroadcast}
            pendingDelete={pendingChatDelete}
            onCleared={() => { setPendingChatBroadcast(null); setPendingChatDelete(null); }}
          />
          {megaphone ? (
            <RoomAudioRenderer />
          ) : (
            audioContext && (
              <SpatialAudioController
                trackPositions={audioTrackPositions}
                myPosition={myPosition}
                audioContext={audioContext}
                isMobile={isMobile}
                areaListenBox={areaListenBox}
              />
            )
          )}
        </>
      )}
      <ProfileMetadataSync profile={profile} />
      {profilePopup && (
        <UserProfilePopup
          userId={profilePopup.userId}
          userName={profilePopup.userName}
          userAvatarUrl={profilePopup.userAvatarUrl}
          userRole={profilePopup.userRole}
          userStatus="online"
          classId={classId}
          currentUserId={localUserId}
          position={profilePopup.position}
          onClose={() => setProfilePopup(null)}
          onSendDM={(uid) => { handleSendDmFromLounge(uid).catch(() => {}); }}
          onMention={handleMentionFromLounge}
        />
      )}
    </div>
  );
}

/**
 * Publishes pending lounge:chat / lounge:chat-delete messages via LiveKit DataChannel.
 * Must be rendered inside a LiveKitRoom context.
 */
function LoungeChatBroadcaster({
  pendingBroadcast,
  pendingDelete,
  onCleared,
}: {
  pendingBroadcast: { message: import('../lib/lounge-chat').LoungeChatMessage; localId: string } | null;
  pendingDelete: string | null;
  onCleared: () => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const encoder = useRef(new TextEncoder());

  useEffect(() => {
    if (!pendingBroadcast || !localParticipant) return;
    const { message } = pendingBroadcast;
    const payload = encoder.current.encode(
      JSON.stringify({
        channelId: 'lounge:chat',
        payload: {
          id: message.id,
          userId: message.userId,
          userName: message.userName,
          userRole: message.userRole,
          text: message.text,
          createdAt: message.createdAt,
        },
      }),
    );
    localParticipant.publishData(payload, { reliable: true }).catch(() => {}).finally(onCleared);
  }, [pendingBroadcast]); // intentionally: re-runs only when pendingBroadcast changes; localParticipant/onCleared are stable refs

  useEffect(() => {
    if (!pendingDelete || !localParticipant) return;
    const payload = encoder.current.encode(
      JSON.stringify({ channelId: 'lounge:chat-delete', payload: { id: pendingDelete } }),
    );
    localParticipant.publishData(payload, { reliable: true }).catch(() => {}).finally(onCleared);
  }, [pendingDelete]); // intentionally: re-runs only when pendingDelete changes; localParticipant/onCleared are stable refs

  return null;
}

function ProfileMetadataSync({ profile }: { profile: { character: string; colorHue: number } }) {
  const { localParticipant } = useLocalParticipant();
  const prevRef = useRef<string>('');

  useEffect(() => {
    if (!localParticipant) return;
    try {
      const currentMeta = localParticipant.metadata ? JSON.parse(localParticipant.metadata) as Record<string, unknown> : {};
      const next = JSON.stringify({
        ...currentMeta,
        loungeCharacter: profile.character,
        loungeColorHue: profile.colorHue,
      });
      if (next !== prevRef.current) {
        prevRef.current = next;
        localParticipant.setMetadata(next).catch(() => {});
      }
    } catch {
      // ignore
    }
  }, [localParticipant, profile.character, profile.colorHue]);

  return null;
}
