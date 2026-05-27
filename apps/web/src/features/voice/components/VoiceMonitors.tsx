'use client';
import { useEffect } from 'react';
import { useParticipants, useConnectionState } from '@livekit/components-react';
import { buildParticipantStatesKey, mapVoiceParticipantStates } from './_lib';

export function ParticipantStateMonitor() {
  const participants = useParticipants();
  const stateKey = buildParticipantStatesKey(participants);
  useEffect(() => {
    const states = mapVoiceParticipantStates(participants);
    window.dispatchEvent(new CustomEvent('voice-participant-states', { detail: states }));
  }, [stateKey]);
  return null;
}

export function ParticipantPresenceMonitor() {
  const participants = useParticipants();
  const presenceKey = participants.map((p) => p.identity).sort().join(',');
  useEffect(() => {
    window.dispatchEvent(new Event('voice-room-presence-changed'));
  }, [presenceKey]);
  return null;
}

/** 연결 상태(connecting/connected/reconnecting/disconnected)를 window 이벤트로 통지. */
export function ConnectionStateMonitor() {
  const state = useConnectionState();
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voice-connection-state', { detail: { state } }));
  }, [state]);
  return null;
}
