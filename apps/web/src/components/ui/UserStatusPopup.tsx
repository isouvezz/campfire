'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Settings, LogOut, Smile, X, MonitorSmartphone } from 'lucide-react';
import { signOut } from 'next-auth/react';
import { Avatar } from './Avatar';
import { StatusIndicator, getStatusLabel } from './StatusIndicator';
import { EmojiPickerButton } from '@/features/chat/components/EmojiPicker';

interface UserStatusPopupProps {
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  currentStatus: string;
  statusMessage: string | null;
  statusEmoji: string | null;
  anchorRect: { left: number; bottom: number } | null;
  onClose: () => void;
  onStatusChange: (status: string) => void;
  onCustomStatus: (message: string | null, emoji: string | null, expiresAt: string | null) => void;
  onOpenProfileSettings: () => void;
  /** "캠프파이어 앱 받기" — 웹 브라우저에서만 제공(데스크톱 셸·모바일 네이티브면 undefined → 항목 숨김). */
  onOpenGetApp?: () => void;
}

const STATUS_OPTIONS = [
  { value: 'online', label: '온라인', color: 'bg-green-500' },
  { value: 'idle', label: '자리비움', color: 'bg-yellow-500' },
  { value: 'dnd', label: '방해금지', color: 'bg-red-500' },
  { value: 'invisible', label: '오프라인으로 표시', color: 'bg-zinc-500' },
];

const EXPIRY_OPTIONS = [
  { label: '해제 안 함', value: null },
  { label: '30분', value: 30 },
  { label: '1시간', value: 60 },
  { label: '4시간', value: 240 },
  { label: '오늘만', value: -1 },
];

export function UserStatusPopup({
  userId, userName, userAvatarUrl, currentStatus, statusMessage, statusEmoji, anchorRect,
  onClose, onStatusChange, onCustomStatus, onOpenProfileSettings, onOpenGetApp,
}: UserStatusPopupProps) {
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customMsg, setCustomMsg] = useState(statusMessage ?? '');
  const [customEmoji, setCustomEmoji] = useState(statusEmoji ?? '');
  const [expiryMinutes, setExpiryMinutes] = useState<number | null>(null);
  // 중첩된 이모지 피커가 열려있는 동안엔 바깥클릭/ESC로 상태 팝업이 닫히지 않게 가드.
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const emojiOpenRef = useRef(false);
  emojiOpenRef.current = emojiPickerOpen;
  const popupRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (emojiOpenRef.current) return;
      if (popupRef.current && !popupRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === 'Escape' && !emojiOpenRef.current) onClose();
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [onClose]);

  function handleSetCustomStatus() {
    const msg = customMsg.trim() || null;
    const emoji = customEmoji.trim() || null;
    let expiresAt: string | null = null;

    if (expiryMinutes === -1) {
      // 오늘 끝
      const endOfDay = new Date();
      endOfDay.setHours(23, 59, 59, 999);
      expiresAt = endOfDay.toISOString();
    } else if (expiryMinutes) {
      expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
    }

    onCustomStatus(msg, emoji, expiresAt);
    setShowCustomForm(false);
    onClose();
  }

  function handleClearCustomStatus() {
    onCustomStatus(null, null, null);
    setShowCustomForm(false);
  }

  const popupStyle = anchorRect ? {
    position: 'fixed' as const,
    left: 12,
    bottom: window.innerHeight - anchorRect.bottom + 4,
    zIndex: 60,
  } : {};

  return createPortal(
    <>
    <div className="fixed inset-0 z-50" onClick={onClose} />
    <div
      ref={popupRef}
      style={popupStyle}
      className="w-[232px] rounded-lg border border-border-strong bg-surface-raised dark:border-control dark:bg-hover shadow-2xl z-[60]"
    >
      {/* 유저 정보 */}
      <div className="flex items-center gap-2.5 border-b border-border-strong dark:border-control px-3 py-3">
        <div className="relative flex-shrink-0">
          <Avatar userId={userId} name={userName} avatarUrl={userAvatarUrl} size="md" />
          <div className="absolute -bottom-0.5 -right-0.5">
            <StatusIndicator status={currentStatus} size="md" />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium text-foreground-strong">{userName}</div>
          {statusMessage && (
            <div className="truncate text-[11px] text-muted-foreground">
              {statusEmoji && <span className="mr-1">{statusEmoji}</span>}
              {statusMessage}
            </div>
          )}
          {!statusMessage && (
            <div className="text-[11px] text-subtle-foreground">{getStatusLabel(currentStatus)}</div>
          )}
        </div>
      </div>

      {/* 커스텀 상태 입력 */}
      {showCustomForm ? (
        <div className="border-b border-border-strong dark:border-control p-3 space-y-2.5">
          <div className="flex items-center gap-2 rounded-md bg-surface-panel pr-2 focus-within:ring-1 focus-within:ring-orange-500">
            <EmojiPickerButton
              onSelect={(e) => setCustomEmoji(e)}
              onOpenChange={setEmojiPickerOpen}
              title="이모지 선택"
              className="flex h-9 w-10 shrink-0 items-center justify-center rounded-l-md text-lg hover:bg-surface-hover"
            >
              {customEmoji ? <span>{customEmoji}</span> : <Smile size={16} className="text-subtle-foreground" />}
            </EmojiPickerButton>
            <input
              type="text"
              value={customMsg}
              onChange={(e) => setCustomMsg(e.target.value)}
              placeholder="상태 메시지..."
              maxLength={50}
              autoFocus
              className="flex-1 bg-transparent py-1.5 text-xs text-foreground-strong placeholder-faint-foreground focus:outline-none"
            />
            {(customEmoji || customMsg) && (
              <button
                type="button"
                onClick={() => { setCustomEmoji(''); setCustomMsg(''); }}
                className="shrink-0 text-subtle-foreground hover:text-hover-foreground"
                title="지우기"
                aria-label="이모지·메시지 지우기"
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div>
            <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-subtle-foreground">자동 해제</div>
            <div className="flex flex-wrap gap-1">
              {EXPIRY_OPTIONS.map((opt) => {
                const active = expiryMinutes === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setExpiryMinutes(opt.value)}
                    className={`rounded-full px-2.5 py-1 text-[11px] transition-colors ${
                      active ? 'bg-orange-600 text-white' : 'bg-surface-panel text-muted-foreground hover:bg-surface-hover'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex gap-1.5 pt-0.5">
            <button
              onClick={handleSetCustomStatus}
              className="flex-1 rounded bg-orange-600 py-1.5 text-xs font-medium text-white hover:bg-orange-500"
            >
              설정
            </button>
            <button
              onClick={() => setShowCustomForm(false)}
              className="rounded px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground-strong"
            >
              취소
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* 상태 선택 */}
          <div className="border-b border-border-strong dark:border-control py-1">
            {STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                onClick={() => { onStatusChange(opt.value.toUpperCase()); onClose(); }}
                className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-xs hover:bg-control/50 ${
                  currentStatus.toLowerCase() === opt.value ? 'text-foreground-strong' : 'text-hover-foreground'
                }`}
              >
                <div className={`h-2.5 w-2.5 rounded-full ${opt.color}`} />
                <span>{opt.label}</span>
                {currentStatus.toLowerCase() === opt.value && (
                  <span className="ml-auto text-[10px] text-subtle-foreground">현재</span>
                )}
              </button>
            ))}
          </div>

          {/* 커스텀 상태 */}
          <div className="border-b border-border-strong dark:border-control py-1">
            {statusMessage ? (
              <div className="flex items-center gap-2 px-3 py-1.5">
                <div className="flex-1 truncate text-xs text-muted-foreground">
                  {statusEmoji && <span className="mr-1">{statusEmoji}</span>}
                  {statusMessage}
                </div>
                <button onClick={handleClearCustomStatus} className="text-subtle-foreground hover:text-hover-foreground">
                  <X size={12} />
                </button>
              </div>
            ) : null}
            <button
              onClick={() => setShowCustomForm(true)}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control/50"
            >
              <Smile size={14} className="text-subtle-foreground" />
              <span>상태 설정하기</span>
            </button>
          </div>
        </>
      )}

      {/* 하단 메뉴 */}
      <div className="py-1">
        {onOpenGetApp && (
          <button
            onClick={() => { onOpenGetApp(); onClose(); }}
            className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control/50"
          >
            <MonitorSmartphone size={14} className="text-subtle-foreground" />
            <span>캠프파이어 앱 받기</span>
          </button>
        )}
        <button
          onClick={() => { onOpenProfileSettings(); onClose(); }}
          className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs text-hover-foreground hover:bg-control/50"
        >
          <Settings size={14} className="text-subtle-foreground" />
          <span>프로필 설정</span>
        </button>
        <button
          onClick={() => signOut({ callbackUrl: '/login' })}
          className="flex w-full items-center gap-2.5 px-3 py-1.5 text-xs text-red-600 dark:text-red-400 hover:bg-control/50"
        >
          <LogOut size={14} />
          <span>로그아웃</span>
        </button>
      </div>
    </div>
    </>,
    document.body,
  );
}
