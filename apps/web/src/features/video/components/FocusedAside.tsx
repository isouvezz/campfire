'use client';

import { ParticipantTile, useLocalParticipant, useRemoteParticipants, useSpeakingParticipants, useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import type { LocalParticipant, RemoteParticipant } from 'livekit-client';

/**
 * focus 모드 우측 사이드 패널 — 좁고 길게 본인 + 발화자 + 화면공유자만 표시.
 *
 * - 본인 카메라: **항상 상단**. 카메라 OFF면 skeleton (avatar+이름).
 * - 발화자(active speakers, 본인 제외) — focus 중복 제외.
 * - 화면공유 publisher의 카메라 — focus 중복 제외.
 * - 그 외 사용자는 표시 X (성능 + 집중).
 */
interface Props {
  focusedIdentity: string | null;
  focusedSource: Track.Source | null;
}

export function FocusedAside({ focusedIdentity, focusedSource }: Props) {
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const speakers = useSpeakingParticipants();
  const screenShareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);

  const localId = localParticipant?.identity ?? null;
  const focusedCameraId = focusedSource === Track.Source.Camera ? focusedIdentity : null;
  const focusedScreenId = focusedSource === Track.Source.ScreenShare ? focusedIdentity : null;

  // identity 모음 (Set으로 dedupe)
  const visibleIds = new Set<string>();
  if (localId) visibleIds.add(localId);
  for (const s of speakers) {
    if (s.identity === localId) continue;          // 본인은 상단으로 이미 포함
    if (s.identity === focusedCameraId) continue;  // focus 중복 제외
    visibleIds.add(s.identity);
  }
  for (const t of screenShareTracks) {
    const id = t.participant.identity;
    if (id === localId) continue;
    if (id === focusedScreenId) continue;          // focus가 화면공유면 제외
    visibleIds.add(id);
  }

  // identity → participant lookup
  const participants = new Map<string, LocalParticipant | RemoteParticipant>();
  if (localParticipant) participants.set(localParticipant.identity, localParticipant);
  for (const p of remoteParticipants) participants.set(p.identity, p);

  // ordered: 본인 → 나머지
  const ordered: (LocalParticipant | RemoteParticipant)[] = [];
  if (localId && visibleIds.has(localId) && participants.has(localId)) {
    ordered.push(participants.get(localId)!);
  }
  for (const id of visibleIds) {
    if (id === localId) continue;
    const p = participants.get(id);
    if (p) ordered.push(p);
  }

  if (ordered.length === 0) return null;

  return (
    <aside className="w-[180px] shrink-0 overflow-y-auto overflow-x-hidden">
      <div className="flex flex-col gap-2 p-1">
        {ordered.map((p) => (
          <Tile key={p.identity} participant={p} />
        ))}
      </div>
    </aside>
  );
}

function Tile({ participant }: { participant: LocalParticipant | RemoteParticipant }) {
  const camPub = participant.getTrackPublication(Track.Source.Camera);
  const cameraOn = camPub !== undefined && !camPub.isMuted;
  const name = participant.name || participant.identity;
  const initial = name.charAt(0) || '?';

  if (cameraOn && camPub) {
    return (
      <div className="aspect-video shrink-0 overflow-hidden rounded-lg bg-zinc-900 [&_.lk-participant-tile]:!h-full [&_.lk-participant-tile]:!w-full [&_video]:!h-full [&_video]:!w-full [&_video]:!object-cover">
        <ParticipantTile trackRef={{ participant, publication: camPub, source: Track.Source.Camera }} />
      </div>
    );
  }

  // skeleton — 카메라 OFF 또는 publication 없음
  return (
    <div className="flex aspect-video shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg bg-zinc-900 text-xs text-zinc-400">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-zinc-700 text-base font-bold text-zinc-300">
        {initial}
      </div>
      <span className="truncate max-w-full px-2 text-[10px]">{name}</span>
    </div>
  );
}
