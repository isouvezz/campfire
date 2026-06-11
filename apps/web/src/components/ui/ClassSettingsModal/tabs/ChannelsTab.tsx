'use client';

import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/ui/Toast';
import { Hash, Volume2, Megaphone, Settings } from 'lucide-react';
import { ChannelSettingsModal } from '@/components/ui/ChannelSettingsModal';
import { useChannelCategories } from '@/features/chat/hooks/useChannelCategories';

interface ChannelItem {
  id: string;
  name: string;
  description: string | null;
  type: string;
  isPrivate: boolean;
  isArchived: boolean;
  categoryId: string | null;
  position: number;
}

function ChannelTypeIcon({ type }: { type: string }) {
  if (type === 'VOICE') return <Volume2 size={14} className="shrink-0 text-muted-foreground" />;
  if (type === 'ANNOUNCEMENT') return <Megaphone size={14} className="shrink-0 text-muted-foreground" />;
  return <Hash size={14} className="shrink-0 text-muted-foreground" />;
}

/** 클래스 설정 > 채널 탭 — 모든 채널(비활성화 포함) 목록 및 활성/비활성 토글. 매니저/ADMIN 전용. */
export function ChannelsTab({ classId }: { classId: string }) {
  const { toast } = useToast();
  const { data: categoriesData } = useChannelCategories(classId);
  const [channels, setChannels] = useState<ChannelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const [settingsChannelId, setSettingsChannelId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/channels?includeArchived=true`);
      if (!res.ok) throw new Error('Failed');
      const json = await res.json() as { data: ChannelItem[] };
      setChannels(json.data ?? []);
    } catch {
      toast('채널 목록을 불러오지 못했습니다', 'error');
    } finally {
      setLoading(false);
    }
  }, [classId, toast]);

  useEffect(() => { void reload(); }, [reload]);

  const toggleArchive = useCallback(async (channel: ChannelItem) => {
    const nextArchived = !channel.isArchived;
    // 낙관적 업데이트
    setChannels((prev) => prev.map((ch) => ch.id === channel.id ? { ...ch, isArchived: nextArchived } : ch));
    setPendingIds((prev) => new Set([...prev, channel.id]));
    try {
      const res = await fetch(`/api/v1/channels/${channel.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isArchived: nextArchived }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(err?.error?.message ?? '처리 중 오류가 발생했습니다');
      }
      toast(nextArchived ? '채널이 비활성화되었습니다' : '채널이 활성화되었습니다', 'success');
    } catch (err) {
      // 롤백
      setChannels((prev) => prev.map((ch) => ch.id === channel.id ? { ...ch, isArchived: channel.isArchived } : ch));
      toast(err instanceof Error ? err.message : '처리 중 오류가 발생했습니다', 'error');
    } finally {
      setPendingIds((prev) => { const next = new Set(prev); next.delete(channel.id); return next; });
    }
  }, [toast]);

  // 설정 모달용 핸들러 — 이름/설명 수정, 삭제, 비활성/활성 토글(모달이 confirm·에러토스트·onClose 처리)
  const updateChannel = useCallback(async (channelId: string, name: string, description?: string | null) => {
    const body: { name: string; description?: string | null } = { name };
    if (description !== undefined) body.description = description;
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json() as { data: { name: string; description: string | null } };
      setChannels((prev) => prev.map((ch) => ch.id === channelId ? { ...ch, name: json.data.name, description: json.data.description } : ch));
      toast('채널이 수정되었습니다', 'success');
    } else {
      toast('채널 수정 실패', 'error');
    }
  }, [toast]);

  const deleteChannel = useCallback(async (channelId: string) => {
    const res = await fetch(`/api/v1/channels/${channelId}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((ch) => ch.id !== channelId));
      toast('채널이 삭제되었습니다', 'success');
    } else {
      toast('채널 삭제 실패', 'error');
    }
  }, [toast]);

  const archiveViaModal = useCallback(async (channelId: string, archive: boolean) => {
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isArchived: archive }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(err?.error?.message ?? '처리 중 오류가 발생했습니다');
    }
    setChannels((prev) => prev.map((ch) => ch.id === channelId ? { ...ch, isArchived: archive } : ch));
    toast(archive ? '채널이 비활성화되었습니다' : '채널이 활성화되었습니다', 'success');
  }, [toast]);

  if (loading) {
    return (
      <div className="space-y-2">
        {[1, 2, 3].map((i) => (
          <div key={i} className="h-12 rounded-lg bg-surface-panel animate-pulse" />
        ))}
      </div>
    );
  }

  if (channels.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-muted-foreground">
        채널이 없습니다.
      </div>
    );
  }

  const active = channels.filter((ch) => !ch.isArchived);
  const archived = channels.filter((ch) => ch.isArchived);
  const settingsChannel = settingsChannelId ? channels.find((ch) => ch.id === settingsChannelId) ?? null : null;

  // 사이드바와 동일한 순서: 미분류 텍스트(헤더 없음) → 카테고리별 텍스트(카테고리 순서대로, 이름 헤더)
  //  → 화상 채널 별도 섹션. 각 그룹 position순. (사이드바는 화상을 카테고리와 무관하게 따로 묶는다.)
  // 카테고리는 useChannelCategories가 position순으로 반환하지만 방어적으로 정렬한다.
  const byPosition = (a: ChannelItem, b: ChannelItem) => (a.position ?? 0) - (b.position ?? 0);
  const orderedCategories = [...(categoriesData?.categories ?? [])].sort((a, b) => a.position - b.position);
  const knownCategoryIds = new Set(orderedCategories.map((c) => c.id));
  const activeText = active.filter((ch) => ch.type !== 'VOICE');
  const activeVoice = active.filter((ch) => ch.type === 'VOICE').sort(byPosition);
  // categoryId가 없거나 알 수 없는 카테고리를 가리키면 미분류로 취급(사이드바 동작과 일치).
  const uncategorizedActive = activeText.filter((ch) => !ch.categoryId || !knownCategoryIds.has(ch.categoryId)).sort(byPosition);
  const categoryGroups = orderedCategories
    .map((cat) => ({ id: cat.id, name: cat.name, items: activeText.filter((ch) => ch.categoryId === cat.id).sort(byPosition) }))
    .filter((group) => group.items.length > 0);

  function ChannelRow({ channel }: { channel: ChannelItem }) {
    const isPending = pendingIds.has(channel.id);
    return (
      <div
        className={`flex items-center justify-between rounded-lg px-3 py-2.5 ${
          channel.isArchived ? 'opacity-50' : 'bg-surface-panel'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <ChannelTypeIcon type={channel.type} />
          <span className={`truncate text-sm ${channel.isArchived ? 'text-muted-foreground line-through' : 'text-foreground-strong'}`}>
            {channel.name}
          </span>
          {channel.isPrivate && (
            <span className="shrink-0 rounded bg-control px-1 py-0.5 text-[10px] text-muted-foreground">비공개</span>
          )}
          {channel.isArchived && (
            <span className="shrink-0 rounded bg-control px-1 py-0.5 text-[10px] text-muted-foreground">비활성</span>
          )}
        </div>
        <div className="ml-3 flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => setSettingsChannelId(channel.id)}
            className="flex items-center gap-1 rounded border border-control px-2.5 py-1 text-xs font-medium text-hover-foreground transition-colors hover:bg-control"
            aria-label={`${channel.name} 채널 설정`}
          >
            <Settings size={12} />
            설정
          </button>
          {/* LECTURE(강의 채팅)는 시스템 채널이라 비활성화(아카이브) 불가 — 서버 PATCH도 차단 */}
          {channel.type !== 'LECTURE' && (
            <button
              disabled={isPending}
              onClick={() => toggleArchive(channel)}
              className="rounded px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-50
                border border-control text-hover-foreground hover:bg-control"
            >
              {channel.isArchived ? '활성화' : '비활성화'}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          활성 채널 ({active.length})
        </h3>
        {active.length === 0 ? (
          <p className="py-3 text-center text-xs text-muted-foreground">활성 채널이 없습니다.</p>
        ) : (
          <div className="space-y-3">
            {/* 미분류 채널 — 사이드바 기본 섹션과 동일하게 헤더 없이 상단 노출 */}
            {uncategorizedActive.length > 0 && (
              <div className="space-y-1">
                {uncategorizedActive.map((ch) => <ChannelRow key={ch.id} channel={ch} />)}
              </div>
            )}
            {/* 카테고리별 그룹 — 카테고리 순서대로, 이름 헤더 */}
            {categoryGroups.map((group) => (
              <div key={group.id}>
                <h4 className="mb-1 truncate px-1 text-[11px] font-medium text-faint-foreground">{group.name}</h4>
                <div className="space-y-1">
                  {group.items.map((ch) => <ChannelRow key={ch.id} channel={ch} />)}
                </div>
              </div>
            ))}
            {/* 화상 채널 — 사이드바와 동일하게 카테고리와 무관한 별도 섹션 */}
            {activeVoice.length > 0 && (
              <div>
                <h4 className="mb-1 truncate px-1 text-[11px] font-medium text-faint-foreground">화상 채널</h4>
                <div className="space-y-1">
                  {activeVoice.map((ch) => <ChannelRow key={ch.id} channel={ch} />)}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {archived.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            비활성 채널 ({archived.length})
          </h3>
          <div className="space-y-1">
            {archived.map((ch) => <ChannelRow key={ch.id} channel={ch} />)}
          </div>
        </div>
      )}

      {settingsChannel && (
        <ChannelSettingsModal
          isOpen
          channelId={settingsChannel.id}
          channelName={settingsChannel.name}
          channelDescription={settingsChannel.description}
          channelType={settingsChannel.type}
          isPrivate={settingsChannel.isPrivate}
          canEdit
          isArchived={settingsChannel.isArchived}
          onArchiveToggle={archiveViaModal}
          onClose={() => setSettingsChannelId(null)}
          onUpdate={updateChannel}
          onDelete={deleteChannel}
        />
      )}
    </div>
  );
}
