'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Users, Hash, ExternalLink } from 'lucide-react';
import Link from 'next/link';

interface GroupMentionPopupProps {
  classId: string;
  /** 그룹 식별 토큰 — 신규 id 임베드 칩은 group.id, 레거시 @@slug 칩은 group.slug. 조회 시 둘 다 매칭. */
  token: string;
  position?: { x: number; y: number };
  onClose: () => void;
  /** 그룹 관리 권한(관리역할/ADMIN). 클래스 설정 모달은 관리자 전용이라, 권한 있을 때만 '그룹 관리에서 보기' 노출. */
  canManage?: boolean;
}

interface GroupDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  members: Array<{
    userId: string;
    userName: string;
  }>;
}

/**
 * 그룹 멘션 칩(`@이름`) 클릭 시 표시되는 팝업.
 * - 그룹명, 설명, 멤버 리스트를 보여주고 그룹 관리 페이지 링크 제공
 * - position 기준으로 클릭 좌표 옆에 띄움 (UserProfilePopup과 동일 패턴)
 * - 외부 클릭/Esc로 닫힘
 */
export function GroupMentionPopup({ classId, token, position, onClose, canManage = false }: GroupMentionPopupProps) {
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const popupRef = useRef<HTMLDivElement>(null);
  // viewport 클램프 — popup 실제 height 측정 후 안 넘치게 조정.
  const [coords, setCoords] = useState<{ left: number | string; top: number | string }>({
    left: position ? Math.max(8, Math.min(position.x, (typeof window !== 'undefined' ? window.innerWidth : 1280) - 296)) : '50%',
    top: position ? Math.max(8, position.y) : '50%',
  });

  useLayoutEffect(() => {
    if (!position || !popupRef.current || typeof window === 'undefined') return;
    const rect = popupRef.current.getBoundingClientRect();
    const margin = 8;
    const maxLeft = window.innerWidth - rect.width - margin;
    const maxTop = window.innerHeight - rect.height - margin;
    const left = Math.max(margin, Math.min(position.x, maxLeft));
    const top = Math.max(margin, Math.min(position.y, maxTop));
    setCoords({ left, top });
  }, [position, detail?.members.length, isLoading]);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setNotFound(false);

    // 2-step: 그룹 list에서 token(id 또는 slug) 매치 → groupId 추출 → 멤버 fetch.
    // 신규 id 임베드 칩은 token=group.id, 레거시 @@slug 칩은 token=group.slug 둘 다 매칭.
    (async () => {
      try {
        const listRes = await fetch(`/api/v1/classes/${classId}/groups`);
        if (!listRes.ok) { if (!cancelled) setNotFound(true); return; }
        const listJson = await listRes.json() as { data: Array<{ id: string; name: string; slug: string; description: string | null }> };
        const found = listJson.data.find((g) => g.id === token || g.slug === token);
        if (!found) { if (!cancelled) setNotFound(true); return; }

        const memRes = await fetch(`/api/v1/classes/${classId}/groups/${found.id}/members`);
        if (cancelled) return;
        const memJson = memRes.ok ? await memRes.json() as { data: Array<{ userId: string; name: string }> } : { data: [] };
        if (cancelled) return;
        setDetail({
          id: found.id,
          name: found.name,
          slug: found.slug,
          description: found.description,
          members: memJson.data.map((m) => ({ userId: m.userId, userName: m.name })),
        });
      } catch {
        if (!cancelled) setNotFound(true);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [classId, token]);

  // 외부 클릭 시 닫기
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={popupRef}
      style={{
        position: 'fixed',
        left: coords.left,
        top: coords.top,
        zIndex: 60,
        ...(position ? {} : { transform: 'translate(-50%, -50%)' }),
      }}
      className="w-72 max-h-[80vh] overflow-y-auto rounded-lg border border-border-strong bg-surface-raised dark:border-control dark:bg-surface-panel shadow-2xl"
    >
      {/* 헤더 */}
      <div className="flex items-center gap-2 border-b border-border-strong bg-surface-panel/50 px-4 py-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-700/40 text-xs font-bold text-orange-700 dark:text-orange-300">@</div>
        <div className="min-w-0 flex-1">
          {isLoading ? (
            <div className="h-3 w-32 animate-pulse rounded bg-control" />
          ) : detail ? (
            <div className="truncate text-sm font-semibold text-foreground-strong">{detail.name}</div>
          ) : (
            <div className="text-sm text-subtle-foreground">그룹을 찾을 수 없습니다</div>
          )}
        </div>
      </div>

      {/* 본문 */}
      <div className="max-h-72 overflow-y-auto">
        {isLoading && (
          <div className="space-y-2 px-4 py-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center gap-2">
                <div className="h-6 w-6 animate-pulse rounded-full bg-control" />
                <div className="h-3 w-24 animate-pulse rounded bg-control" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && notFound && (
          <div className="px-4 py-6 text-center text-xs text-subtle-foreground">
            <p>이 채널의 그룹 목록에서 해당 그룹을 찾을 수 없습니다.</p>
            <p className="mt-1 text-faint-foreground">삭제됐거나 다른 클래스 그룹일 수 있습니다.</p>
          </div>
        )}

        {!isLoading && detail && (
          <>
            {detail.description && (
              <div className="border-b border-border-strong/50 px-4 py-2 text-[11px] text-muted-foreground">
                {detail.description}
              </div>
            )}
            <div className="px-3 py-2">
              <div className="mb-1.5 flex items-center gap-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">
                <Users size={10} />
                <span>멤버 {detail.members.length}명</span>
              </div>
              {detail.members.length === 0 ? (
                <p className="px-1 py-2 text-[11px] text-subtle-foreground">아직 멤버가 없습니다</p>
              ) : (
                detail.members.slice(0, 8).map((m) => (
                  <div key={m.userId} className="flex items-center gap-2 rounded px-1 py-1 hover:bg-hover/60">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-700 text-[10px] font-bold text-white">
                      {m.userName.charAt(0)}
                    </div>
                    <span className="min-w-0 flex-1 truncate text-xs text-hover-foreground">{m.userName}</span>
                  </div>
                ))
              )}
              {detail.members.length > 8 && (
                <p className="px-1 pt-1 text-[10px] text-faint-foreground">외 {detail.members.length - 8}명…</p>
              )}
            </div>
          </>
        )}
      </div>

      {/* 푸터 — 그룹 관리 페이지 링크. 클래스 설정 모달은 관리자 전용이라 권한 있을 때만 노출. */}
      {detail && canManage && (
        <Link
          href={`/c/${classId}/chat?settings=groups`}
          onClick={onClose}
          className="flex items-center justify-center gap-1.5 border-t border-border-strong bg-surface-panel/50 px-4 py-2 text-[11px] text-muted-foreground transition-colors hover:bg-hover/60 hover:text-foreground-strong"
        >
          <Hash size={11} />
          <span>그룹 관리에서 보기</span>
          <ExternalLink size={10} />
        </Link>
      )}
    </div>
  );
}
