'use client';
import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { useLocalParticipant, useRemoteParticipants, useRoomContext } from '@livekit/components-react';
import { RoomEvent, type RemoteParticipant } from 'livekit-client';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { AnimationState } from '../lib/animation-state';
import type { LoungeChatMessage } from '../lib/lounge-chat';
import { isPowerUserLounge } from '../lib/role-utils';
import { useLoungePositionSync } from '../hooks/useLoungePositionSync';

interface Props {
  myPosition: { x: number; y: number };
  myAnimation: AnimationState;
  setRemotePositions: Dispatch<SetStateAction<Map<string, { x: number; y: number }>>>;
  setRemoteAnimations: Dispatch<SetStateAction<Map<string, AnimationState>>>;
  megaphoneOn?: boolean;
  setRemoteMegaphones?: Dispatch<SetStateAction<Map<string, boolean>>>;
  /** Called when a remote lounge:chat message is received (full message object) */
  onRemoteChatMessage?: (message: LoungeChatMessage) => void;
  /**
   * Called when a remote lounge:chat-delete is received.
   * @param id - message id to delete
   * @param senderIdentity - participant.identity of the sender (for ownership check)
   * @param senderIsPower - whether the sender has power-user lounge role
   */
  onRemoteChatDelete?: (id: string, senderIdentity: string, senderIsPower: boolean) => void;
  /**
   * Phase 4a Task 12: 활동 추적용 라운지 좌표 동기화 대상 classId.
   * 전달 시 1초 후 SPAWN 1회 + 30s 주기 SAMPLE을 best-effort REST upsert.
   * 미전달 시 sync 비활성 (broadcast 로직에는 영향 없음).
   */
  classId?: string | null;
}

/**
 * 내 좌표·애니메이션을 100ms 간격으로 LOSSY broadcast.
 * 원격 데이터 수신 시 setRemotePositions / setRemoteAnimations 로 부모에 알림.
 * 본인 좌표는 ref로 추적 (state로 매 100ms re-render 방지).
 */
export function PositionSyncController({ myPosition, myAnimation, setRemotePositions, setRemoteAnimations, megaphoneOn, setRemoteMegaphones, onRemoteChatMessage, onRemoteChatDelete, classId }: Props) {
  const roomCtx = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const myPosRef = useRef(myPosition);
  myPosRef.current = myPosition;
  const myAnimRef = useRef(myAnimation);
  myAnimRef.current = myAnimation;
  const megaphoneOnRef = useRef(megaphoneOn ?? false);
  megaphoneOnRef.current = megaphoneOn ?? false;
  const onRemoteChatMessageRef = useRef(onRemoteChatMessage);
  onRemoteChatMessageRef.current = onRemoteChatMessage;
  const onRemoteChatDeleteRef = useRef(onRemoteChatDelete);
  onRemoteChatDeleteRef.current = onRemoteChatDelete;
  const sendLockRef = useRef(false);
  const sendAnimLockRef = useRef(false);
  const sendMegaphoneLockRef = useRef(false);
  const remoteMapRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const animMapRef = useRef<Map<string, AnimationState>>(new Map());
  const megaphoneMapRef = useRef<Map<string, boolean>>(new Map());
  const encoder = useRef(new TextEncoder());
  const decoder = useRef(new TextDecoder());

  useEffect(() => {
    function onData(payload: Uint8Array, participant?: RemoteParticipant) {
      if (!participant) return;
      try {
        const data = JSON.parse(decoder.current.decode(payload)) as {
          channelId?: string;
          payload?: unknown;
        };
        if (data.channelId === 'lounge:position') {
          const pos = data.payload as { x: number; y: number } | undefined;
          if (pos) {
            remoteMapRef.current.set(participant.identity, { x: pos.x, y: pos.y });
          }
        } else if (data.channelId === 'lounge:animation') {
          const anim = data.payload as AnimationState | undefined;
          if (anim) {
            animMapRef.current.set(participant.identity, anim);
          }
        } else if (data.channelId === 'lounge:megaphone') {
          // F2a: 권한자(instructor/assistant/admin)만 megaphone 표시. participant metadata 기준.
          const msg = data.payload as { on: boolean } | undefined;
          if (msg !== undefined) {
            let senderRole: string | null = null;
            try {
              const meta = JSON.parse(participant.metadata ?? '{}') as { loungeRole?: string };
              senderRole = meta.loungeRole ?? null;
            } catch {}
            if (isPowerUserLounge(senderRole)) {
              megaphoneMapRef.current.set(participant.identity, msg.on);
            }
            // 학생 role이면 payload 무시
          }
        } else if (data.channelId === 'lounge:chat') {
          // F2b: payload의 userId/userName 신뢰하지 않고 participant에서 강제 override.
          const msg = data.payload as { id?: string; userId?: string; userName?: string; userRole?: string; text: string; createdAt?: string } | undefined;
          if (msg?.text) {
            let senderName = participant.identity;
            let senderRole = 'STUDENT';
            try {
              const meta = JSON.parse(participant.metadata ?? '{}') as { loungeName?: string; loungeRole?: string };
              senderName = meta.loungeName ?? participant.name ?? participant.identity;
              senderRole = (meta.loungeRole ?? 'student').toUpperCase();
            } catch {}
            onRemoteChatMessageRef.current?.({
              id: msg.id ?? `remote-${Date.now()}`,
              userId: participant.identity,     // 강제 override
              userName: senderName,             // metadata 기반
              userRole: senderRole,             // metadata 기반
              text: msg.text,
              createdAt: msg.createdAt ?? new Date().toISOString(),
            });
          }
        } else if (data.channelId === 'lounge:chat-delete') {
          // F2c: 권한자 또는 메시지 본인만 delete 수행. participant.identity 기준.
          const msg = data.payload as { id: string; messageUserId?: string } | undefined;
          if (msg?.id) {
            let senderRole: string | null = null;
            try {
              const meta = JSON.parse(participant.metadata ?? '{}') as { loungeRole?: string };
              senderRole = meta.loungeRole ?? null;
            } catch {}
            // onRemoteChatDelete 콜백에 발신자 identity 함께 전달해 권한 검증
            onRemoteChatDeleteRef.current?.(msg.id, participant.identity, isPowerUserLounge(senderRole));
          }
        }
      } catch {}
    }
    roomCtx.on(RoomEvent.DataReceived, onData);
    return () => {
      roomCtx.off(RoomEvent.DataReceived, onData);
    };
  }, [roomCtx]);

  // Clean up departed participants from all maps
  useEffect(() => {
    const liveIds = new Set(remoteParticipants.map((p) => p.identity));
    for (const id of remoteMapRef.current.keys()) {
      if (!liveIds.has(id)) remoteMapRef.current.delete(id);
    }
    for (const id of animMapRef.current.keys()) {
      if (!liveIds.has(id)) animMapRef.current.delete(id);
    }
    for (const id of megaphoneMapRef.current.keys()) {
      if (!liveIds.has(id)) megaphoneMapRef.current.delete(id);
    }
  }, [remoteParticipants]);

  const sendPosition = useCallback(async () => {
    if (sendLockRef.current) return;
    sendLockRef.current = true;
    try {
      const payload = encoder.current.encode(
        JSON.stringify({ channelId: 'lounge:position', payload: myPosRef.current }),
      );
      await localParticipant.publishData(payload, { reliable: false });
    } catch {}
    finally {
      sendLockRef.current = false;
    }
  }, [localParticipant]);

  const sendAnimation = useCallback(async () => {
    if (sendAnimLockRef.current) return;
    sendAnimLockRef.current = true;
    try {
      const payload = encoder.current.encode(
        JSON.stringify({ channelId: 'lounge:animation', payload: myAnimRef.current }),
      );
      await localParticipant.publishData(payload, { reliable: false });
    } catch {}
    finally {
      sendAnimLockRef.current = false;
    }
  }, [localParticipant]);

  const sendMegaphone = useCallback(async () => {
    if (sendMegaphoneLockRef.current) return;
    sendMegaphoneLockRef.current = true;
    try {
      const payload = encoder.current.encode(
        JSON.stringify({ channelId: 'lounge:megaphone', payload: { on: megaphoneOnRef.current } }),
      );
      await localParticipant.publishData(payload, { reliable: true });
    } catch {}
    finally {
      sendMegaphoneLockRef.current = false;
    }
  }, [localParticipant]);

  // I2: megaphone is event-driven — send once on change, not every 100ms tick
  const isMegaphoneMountRef = useRef(true);
  useEffect(() => {
    if (isMegaphoneMountRef.current) {
      isMegaphoneMountRef.current = false;
      return;
    }
    sendMegaphone();
  }, [megaphoneOn, sendMegaphone]);

  // Broadcast 최적화:
  //  - send: 변동 시만(1px 이상) max 매 100ms throttle + 정지 시 500ms keepalive
  //    → 모두 정지 시 5×, 일부 walk 시 부담 ~40% 감소. 새 join 시도 500ms 안에 sync.
  //  - setState: 300ms throttle (LoungeRoom cascade re-render 1/3). LoungeViewport 내부 100ms interpolation으로 부드러움 유지.
  useEffect(() => {
    const POS_THRESHOLD = 1;       // 1px 이상 변동 시만 broadcast
    const KEEPALIVE_MS = 500;       // idle 시 keepalive 주기
    const lastSent: { x: number; y: number; anim: string | null; at: number } = {
      x: Number.NaN, y: Number.NaN, anim: null, at: 0,
    };
    const sendInterval = setInterval(() => {
      const now = performance.now();
      const pos = myPosRef.current;
      const anim = myAnimRef.current;
      const moved = !(Math.abs(pos.x - lastSent.x) < POS_THRESHOLD && Math.abs(pos.y - lastSent.y) < POS_THRESHOLD);
      const animChanged = anim !== lastSent.anim;
      const keepalive = now - lastSent.at >= KEEPALIVE_MS;
      if (moved || keepalive) {
        sendPosition();
        lastSent.x = pos.x;
        lastSent.y = pos.y;
        lastSent.at = now;
      }
      if (animChanged || keepalive) {
        sendAnimation();
        lastSent.anim = anim;
        lastSent.at = now;
      }
    }, SPATIAL_DEFAULTS.positionBroadcastIntervalMs);
    const stateInterval = setInterval(() => {
      setRemotePositions(new Map(remoteMapRef.current));
      setRemoteAnimations(new Map(animMapRef.current));
      if (setRemoteMegaphones) {
        setRemoteMegaphones(new Map(megaphoneMapRef.current));
      }
    }, SPATIAL_DEFAULTS.positionBroadcastIntervalMs * 3);
    return () => {
      clearInterval(sendInterval);
      clearInterval(stateInterval);
    };
  }, [sendPosition, sendAnimation, setRemotePositions, setRemoteAnimations, setRemoteMegaphones]);

  // Phase 4a Task 12: 활동 추적용 좌표 REST upsert.
  // 기존 myPosRef (매 render마다 .current = myPosition 갱신) 재사용 — 별도 ref 추가 불필요.
  // myPosRef 자체 identity가 stable하므로 빈 deps useCallback이 안전 (getCurrentPos가 매 호출 시 최신 좌표 반환).
  const getCurrentPos = useCallback(
    () => ({ x: myPosRef.current.x, y: myPosRef.current.y }),
    [],
  );
  useLoungePositionSync(classId ?? null, getCurrentPos);

  return null;
}
