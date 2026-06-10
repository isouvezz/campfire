'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, X, Hash, AtSign, MessageSquare } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ActivityList } from './ActivityList';
import { ActivityDetail } from './ActivityDetail';
import { ThreadPanel } from '../ThreadPanel';
import { activityDedupeKey, type ActivityItem } from '../../lib/activity';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

function ActivityPaneHeader({ leading, icon, title, onTitleClick, close, closeMobileOnly }: {
  leading?: React.ReactNode;
  icon?: React.ReactNode;
  title?: string;
  onTitleClick?: () => void;
  close?: { label: string; onClick: () => void };
  /** true면 닫기 X를 모바일에서만 노출(md:hidden). pane1(목록)은 데스크톱에선 pane2 X가 닫기를 담당하므로
   *  모바일 목록 뷰에서만 닫기 X가 필요. */
  closeMobileOnly?: boolean;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-strong bg-surface-panel/50 px-4">
      <div className="flex min-w-0 items-center gap-2">
        {leading}
        {icon && <span className="text-muted-foreground">{icon}</span>}
        {title != null && (onTitleClick
          ? <button type="button" onClick={onTitleClick} className="truncate text-sm font-medium md:text-base md:font-bold text-foreground-strong hover:underline">{title}</button>
          : <h3 className="truncate text-sm font-medium md:text-base md:font-bold text-foreground-strong">{title}</h3>)}
      </div>
      {close && (
        <button type="button" aria-label={close.label} onClick={close.onClick} className={`rounded-md p-1 text-muted-foreground hover:text-foreground-strong ${closeMobileOnly ? 'md:hidden' : ''}`}>
          <X size={18} />
        </button>
      )}
    </div>
  );
}

export function ActivityHub({
  classId,
  currentUserId,
  onClose,
  onJumpToChannel,
  onMarkAsRead,
  socket = null,
  resolveChannelMeta,
  classRole,
}: {
  classId: string;
  currentUserId: string;
  onClose: () => void;
  onJumpToChannel: (channelId: string, messageId: string, parentMessageId?: string) => void;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  socket?: Socket | null;
  resolveChannelMeta?: (channelId: string) => { channelType: string; isPrivate: boolean; canAccessContent: boolean } | undefined;
  classRole?: string;
}) {
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [pane3, setPane3] = useState<{ parentId: string; highlightReplyId?: string } | null>(null);
  const selectedKey = selected ? activityDedupeKey(selected) : null;

  const mobileView: 'list' | 'detail' | 'thread' = pane3
    ? 'thread'
    : mobileDetail
      ? 'detail'
      : 'list';

  // 네이티브 안드로이드 백버튼 — 허브가 열려 있는 동안 pane을 한 단계씩 되돌린다(LIFO로 ChatPanel의
  // 허브-닫기 핸들러보다 먼저 평가). 스레드(pane3) → 상세(목록으로) → (미소비) 허브 닫기는 ChatPanel이 처리.
  useEffect(() => {
    if (!isNativeMobile()) return;
    return pushBackHandler(() => {
      if (pane3) { setPane3(null); return true; }
      if (mobileDetail) { setMobileDetail(false); return true; }
      return false;
    });
  }, [pane3, mobileDetail]);

  const handleSelect = (item: ActivityItem) => {
    setSelected(item);
    setMobileDetail(true);
    // 멘션이 스레드 답글이면(부모 threadId) 채널 채팅(부모로 스크롤)과 함께 그 스레드를 pane3에 자동 오픈.
    if (item.type === 'mention' && item.threadId) {
      setPane3({ parentId: item.threadId, highlightReplyId: item.refMessageId });
    } else {
      setPane3(null);
    }
  };

  // pane2 헤더 콘텐츠
  let p2Icon: React.ReactNode = null;
  let p2Title: string | undefined = undefined;
  let p2TitleClick: (() => void) | undefined;
  if (selected?.type === 'dm') {
    p2Icon = <AtSign size={14} />;
    p2Title = selected.otherUser.name;
    // DM은 채널 라우트(/chat)가 아니라 /dm 라우트라 onJumpToChannel로 이동 불가 → 타이틀 비클릭(표시만).
  } else if (selected?.type === 'mention') {
    p2Icon = <Hash size={14} />;
    p2Title = selected.channelName ?? '';
    // L3: 타이틀 점프 대상을 행-선택(resolveDetailKind)과 일치시킨다 — 스레드답글이면 부모(threadId)로 스크롤,
    // 일반 멘션이면 refMessageId. 스레드답글은 parentMessageId(=threadId)도 함께 넘겨 타채널 점프 시
    // AppShell이 스레드 패널을 열고 답글로 스크롤하도록(행-선택의 pane3 자동열기와 동치).
    p2TitleClick = () => {
      const sel = selected;
      if (sel.threadId) {
        onJumpToChannel(sel.channelId, sel.refMessageId, sel.threadId);
      } else {
        onJumpToChannel(sel.channelId, sel.refMessageId);
      }
    };
  } else if (selected?.type === 'thread') {
    p2Icon = <MessageSquare size={14} />;
    p2Title = '스레드';
  }

  return (
    <div className="flex h-full">
      {/* pane1 */}
      <div
        className={`${mobileView === 'list' ? 'flex' : 'hidden'} w-full flex-col border-r border-border-strong/50 md:flex md:w-[360px] md:shrink-0`}
      >
        <ActivityPaneHeader title="내 활동" close={{ label: '내 활동 닫기', onClick: onClose }} closeMobileOnly />
        <div className="min-h-0 flex-1">
          <ActivityList
            classId={classId}
            selectedKey={selectedKey}
            onSelect={handleSelect}
            socket={socket}
            currentUserId={currentUserId}
            onTabChange={() => {
              setSelected(null);
              setPane3(null);
              setMobileDetail(false);
            }}
          />
        </div>
      </div>

      {/* pane2 — 항상 렌더; X는 허브 닫기 */}
      <div
        className={`${mobileView === 'detail' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}
      >
        <ActivityPaneHeader
          leading={
            selected
              ? (
                <button
                  type="button"
                  aria-label="뒤로"
                  onClick={() => setMobileDetail(false)}
                  className="md:hidden rounded-md p-1 text-muted-foreground"
                >
                  <ArrowLeft size={18} />
                </button>
              )
              : undefined
          }
          icon={selected ? p2Icon : undefined}
          title={selected ? p2Title : undefined}
          onTitleClick={p2TitleClick}
          close={{ label: '내 활동 닫기', onClick: onClose }}
        />
        <div className="min-h-0 flex-1">
          <ActivityDetail
            item={selected}
            classId={classId}
            currentUserId={currentUserId}
            onJumpToChannel={onJumpToChannel}
            onMarkAsRead={onMarkAsRead}
            onOpenThread={(parentId, highlightReplyId) => setPane3({ parentId, highlightReplyId })}
            onClose={onClose}
            socket={socket}
            resolveChannelMeta={resolveChannelMeta}
            classRole={classRole}
          />
        </div>
      </div>

      {/* pane3 — X는 스레드만 닫기 */}
      {pane3 && (
        <div
          className={`${mobileView === 'thread' ? 'flex' : 'hidden'} w-full flex-col md:flex md:w-[380px] md:shrink-0 md:border-l md:border-border-strong/50`}
        >
          <ActivityPaneHeader
            icon={<MessageSquare size={14} />}
            title="스레드"
            close={{ label: '스레드 닫기', onClick: () => setPane3(null) }}
          />
          {/* min-w-0 + overflow-hidden: ThreadPanel min-content(>380px)가 pane3 폭을 넘쳐 상위
              overflow-hidden ChatPanel이 가로 스크롤되며 absolute 활동 오버레이를 좌측으로 끌어
              pane1(목록)이 사이드바 뒤로 잘리던 연쇄를 차단(정규 RightSidebarShell과 동일 제약). */}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <ThreadPanel
              hideHeader
              parentMessageId={pane3.parentId}
              highlightReplyId={pane3.highlightReplyId}
              currentUserId={currentUserId}
              classId={classId}
              onClose={() => setPane3(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
