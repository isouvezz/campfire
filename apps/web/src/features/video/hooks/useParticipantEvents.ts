'use client';

import { useEffect, useState } from 'react';
import { useRoomContext } from '@livekit/components-react';
import { ParticipantEvent, RoomEvent, type Participant, type Room } from 'livekit-client';

/**
 * 어떤 ParticipantEvent들을 구독할지 정의. 모두 같은 bump 핸들러로 묶임.
 *
 * 기본값(default)은 ParticipantsPanel/RaisedHandsPanel에서 공통으로 필요했던 셋.
 * 호출자가 더 좁은 셋만 필요하면 events prop으로 override 가능.
 */
export interface UseParticipantEventsOptions {
  events?: readonly ParticipantEvent[];
}

const DEFAULT_EVENTS: readonly ParticipantEvent[] = [
  ParticipantEvent.AttributesChanged,
  ParticipantEvent.TrackMuted,
  ParticipantEvent.TrackUnmuted,
  ParticipantEvent.IsSpeakingChanged,
  // 카메라/화면공유 켜기 = 트랙 publish (mute/unmute가 아님). 본인은 LocalTrackPublished,
  // 원격은 TrackPublished. 이게 없으면 카메라 ON이 참가자 리스트에 즉시 반영되지 않음.
  ParticipantEvent.TrackPublished,
  ParticipantEvent.TrackUnpublished,
  ParticipantEvent.LocalTrackPublished,
  ParticipantEvent.LocalTrackUnpublished,
];

/**
 * Room의 모든 participant에 동일 bump 핸들러를 attach하고, ParticipantConnected/Disconnected
 * 시점에 동적으로 add/remove. setTick 패턴을 hook 내부로 캡슐화 — 호출 컴포넌트는 hook 호출만으로
 * participant 상태 변화에 re-render 됨.
 *
 * 누수 방어:
 *   - identity 기준 Map으로 attached set 관리 → 동일 instance에 중복 attach 차단(idempotent).
 *   - RoomConnected/Reconnected 시 SDK가 participant instance를 재생성하더라도 stale instance에
 *     attach된 listener는 cleanup에서 일괄 off.
 *   - 새 instance 등장(identity는 같지만 reference 다름)을 ParticipantConnected에서 감지하면
 *     기존 stale entry detach 후 새 instance attach.
 *
 * 호출 컴포넌트의 useEffect deps에 participants 배열을 넣으면 매 render마다 폭주하므로 금지 —
 * 이 hook은 room ref만 의존하면 충분하다.
 */
export function useParticipantEvents(options?: UseParticipantEventsOptions): void {
  const room = useRoomContext();
  // events 배열 stable 보장 — 호출자가 inline array 넘기더라도 deps 폭주 방지.
  // 단순 길이/원소 hash 대신 reference equality에 의존하므로 호출자는 module-level 상수를
  // 권장한다. (default 사용 시 자동으로 안정.)
  const events = options?.events ?? DEFAULT_EVENTS;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!room) return;
    const bump = () => setTick((t) => t + 1);
    // identity → 현재 attach된 Participant instance. 같은 identity로 instance가 바뀌면
    // 기존 instance에서 detach 후 새 instance에 attach.
    const attached = new Map<string, Participant>();

    const attach = (p: Participant) => {
      const prev = attached.get(p.identity);
      if (prev === p) return; // idempotent — 동일 instance 중복 attach 방어
      if (prev) detachInstance(prev);
      // for-loop에서 ParticipantEvent union이 keyof ParticipantEventCallbacks로 좁혀지지 않아
      // SDK의 generic on/off signature와 충돌. union의 모든 변종이 키 매핑에 존재하므로 cast 안전.
      for (const evt of events) (p.on as (e: ParticipantEvent, fn: () => void) => Participant)(evt, bump);
      attached.set(p.identity, p);
    };

    const detachInstance = (p: Participant) => {
      for (const evt of events) (p.off as (e: ParticipantEvent, fn: () => void) => Participant)(evt, bump);
    };

    const detach = (p: Participant) => {
      const current = attached.get(p.identity);
      // disconnect 이벤트는 항상 입장 시 attach된 instance를 전달. 안전상 둘 다 detach.
      if (current && current !== p) detachInstance(current);
      detachInstance(p);
      attached.delete(p.identity);
    };

    attach(room.localParticipant);
    room.remoteParticipants.forEach(attach);
    room.on(RoomEvent.ParticipantConnected, attach);
    room.on(RoomEvent.ParticipantDisconnected, detach);

    return () => {
      room.off(RoomEvent.ParticipantConnected, attach);
      room.off(RoomEvent.ParticipantDisconnected, detach);
      attached.forEach((p) => detachInstance(p));
      attached.clear();
    };
  }, [room, events]);
}

/**
 * 테스트용: 실제 useRoomContext 없이 Room mock으로 동작 검증.
 * production 경로에서는 사용 금지.
 */
export function _useParticipantEventsWithRoom(room: Room | null, options?: UseParticipantEventsOptions): void {
  const events = options?.events ?? DEFAULT_EVENTS;
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!room) return;
    const bump = () => setTick((t) => t + 1);
    const attached = new Map<string, Participant>();

    const attach = (p: Participant) => {
      const prev = attached.get(p.identity);
      if (prev === p) return;
      if (prev) detachInstance(prev);
      // for-loop에서 ParticipantEvent union이 keyof ParticipantEventCallbacks로 좁혀지지 않아
      // SDK의 generic on/off signature와 충돌. union의 모든 변종이 키 매핑에 존재하므로 cast 안전.
      for (const evt of events) (p.on as (e: ParticipantEvent, fn: () => void) => Participant)(evt, bump);
      attached.set(p.identity, p);
    };

    const detachInstance = (p: Participant) => {
      for (const evt of events) (p.off as (e: ParticipantEvent, fn: () => void) => Participant)(evt, bump);
    };

    const detach = (p: Participant) => {
      const current = attached.get(p.identity);
      if (current && current !== p) detachInstance(current);
      detachInstance(p);
      attached.delete(p.identity);
    };

    attach(room.localParticipant);
    room.remoteParticipants.forEach(attach);
    room.on(RoomEvent.ParticipantConnected, attach);
    room.on(RoomEvent.ParticipantDisconnected, detach);

    return () => {
      room.off(RoomEvent.ParticipantConnected, attach);
      room.off(RoomEvent.ParticipantDisconnected, detach);
      attached.forEach((p) => detachInstance(p));
      attached.clear();
    };
  }, [room, events]);
}
