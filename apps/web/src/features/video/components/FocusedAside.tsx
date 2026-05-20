'use client';

import { ParticipantTile, useLocalParticipant, useRemoteParticipants, useSpeakingParticipants, useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import type { LocalParticipant, RemoteParticipant } from 'livekit-client';

/**
 * focus 모드 우측 사이드 패널 — 좁고 길게 본인 + 발화자 + 화면공유자 카메라 표시.
 *
 * - 본인 카메라: **항상 상단**. 카메라 OFF면 skeleton (avatar+이름).
 * - 발화자(active speakers, 본인 제외): 사이드에 카메라.
 * - 화면공유 publisher의 카메라(본인 제외): 사이드에 카메라.
 * - 그 외 사용자는 표시 X.
 *
 * focus 중복 처리: focus는 "화면(공유 또는 카메라)"이고 사이드는 "카메라"라
 * source가 달라도 같은 사람이 양쪽 다 보여야 함 (사용자 인지 도움). 제외 로직 X.
 */
export function FocusedAside() {
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const speakers = useSpeakingParticipants();
  const screenShareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);

  const localId = localParticipant?.identity ?? null;

  // identity 모음 (Set으로 dedupe). 본인 + speakers + share publishers, 본인 외 제외 정책 없음.
  const visibleIds = new Set<string>();
  if (localId) visibleIds.add(localId);
  for (const s of speakers) {
    if (s.identity === localId) continue;
    visibleIds.add(s.identity);
  }
  for (const t of screenShareTracks) {
    const id = t.participant.identity;
    if (id === localId) continue;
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
