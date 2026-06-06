'use client';
import { useEffect, useState } from 'react';
import { ParticipantTile, useRemoteParticipants, useTracks } from '@livekit/components-react';
import { RemoteTrackPublication, Track } from 'livekit-client';
import { getGridPageMetrics } from '@/features/video/components/_lib';

/**
 * 조감 grid 모드 — 전체 참가자를 7열 그리드로 표시, 49명/페이지 페이지네이션.
 * 강의 birdseye와 동일 패턴(useTracks + 페이지네이션) — 50명 burst subscribe로 인한
 * signaling 폭주 / client keepalive timeout 회피.
 *
 * Subscribe는 useTracks가 LiveKit SDK 내부에서 처리하므로 수동 setSubscribed 불필요.
 * adaptiveStream + dynacast가 ParticipantTile 크기·visibility에 따라 layer 동적 활성.
 */
const ITEMS_PER_PAGE = 49;
const COLS = 7;

export function LoungeBirdseyeGrid() {
  const [currentPage, setCurrentPage] = useState(0);
  const remoteParticipants = useRemoteParticipants({});

  const tracks = useTracks(
    [{ source: Track.Source.Camera, withPlaceholder: true }],
    { onlySubscribed: false },
  );

  // NearbyVideoPanel이 spatial 범위 외 사람들을 setSubscribed(false)로 frozen 시킨 상태이므로
  // birdseye 진입 시 LoungeBirdseyeGrid가 직접 모든 unsubscribed publication을 subscribe로 토글.
  // 단 50ms stagger로 burst 회피 — 50명 × 50ms ≈ 2.5초에 걸쳐 점진 활성.
  // exit 시 cleanup 불필요: NearbyVideoPanel이 re-mount되어 자체 spatial 정책으로 다시 정리.
  useEffect(() => {
    let cancelled = false;
    const pending: RemoteTrackPublication[] = [];
    for (const p of remoteParticipants) {
      const camPub = p.getTrackPublication(Track.Source.Camera);
      if (camPub instanceof RemoteTrackPublication && !camPub.isSubscribed) {
        pending.push(camPub);
      }
    }
    let i = 0;
    const tick = () => {
      if (cancelled || i >= pending.length) return;
      const pub = pending[i];
      if (pub) { try { pub.setSubscribed(true); } catch {} }
      i++;
      if (i < pending.length) setTimeout(tick, 50);
    };
    tick();
    return () => { cancelled = true; };
  }, [remoteParticipants]);

  // 정렬: 본인 첫 번째 + 나머지 이름순(한글/영문 혼합 'ko' locale)
  const orderedTracks = [...tracks].sort((a, b) => {
    if (a.participant.isLocal) return -1;
    if (b.participant.isLocal) return 1;
    const an = a.participant.name ?? a.participant.identity;
    const bn = b.participant.name ?? b.participant.identity;
    return an.localeCompare(bn, 'ko');
  });

  const { totalPages, safePage, start, end } = getGridPageMetrics(
    orderedTracks.length, ITEMS_PER_PAGE, currentPage,
  );
  const paginated = orderedTracks.slice(start, end);

  if (orderedTracks.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-zinc-500">
        활동 중인 참가자 없음
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto p-3">
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))` }}
        >
          {paginated.map((tr, i) => (
            <div
              key={`${tr.participant.identity}-${tr.source}-${i}`}
              className="aspect-video overflow-hidden rounded-lg bg-zinc-900 ring-1 ring-zinc-700"
            >
              <ParticipantTile trackRef={tr} className="!h-full !w-full" />
            </div>
          ))}
        </div>
      </div>
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-1.5 border-t border-zinc-800 bg-[#232428]/60 px-4 py-2">
          <button
            onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
            disabled={safePage === 0}
            className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-zinc-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
          >
            ← 이전
          </button>
          {Array.from({ length: totalPages }, (_, i) => (
            <button
              key={i}
              onClick={() => setCurrentPage(i)}
              className={`h-7 w-7 rounded text-xs font-medium transition-colors ${
                i === safePage ? 'bg-orange-600 text-white' : 'text-muted-foreground hover:bg-zinc-700 hover:text-white'
              }`}
            >
              {i + 1}
            </button>
          ))}
          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
            disabled={safePage >= totalPages - 1}
            className="rounded px-2 py-1 text-xs text-muted-foreground hover:bg-zinc-700 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
          >
            다음 →
          </button>
          <span className="ml-2 text-[11px] text-zinc-500">
            {orderedTracks.length}명 중 {safePage * ITEMS_PER_PAGE + 1}-{Math.min((safePage + 1) * ITEMS_PER_PAGE, orderedTracks.length)}
          </span>
        </div>
      )}
    </div>
  );
}
