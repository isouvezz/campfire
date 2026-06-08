'use client';

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Smile } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useCustomEmojiCtx } from './CustomEmojiContext';
import { CustomEmojiUploadModal } from './CustomEmojiUploadModal';

const Picker = lazy(() => import('@emoji-mart/react').then((mod) => ({ default: mod.default })));

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
  /** 트리거 버튼 내용 — 미지정 시 Smile 아이콘(기본 채팅 반응 버튼). */
  children?: ReactNode;
  /** 트리거 버튼 className 오버라이드. */
  className?: string;
  /** 트리거 버튼 title/aria-label. */
  title?: string;
  /** 피커 열림/닫힘 변화 알림 — 부모 팝업의 바깥클릭 닫힘과 충돌 회피용. */
  onOpenChange?: (open: boolean) => void;
  /** 비활성화 — 트리거 버튼을 disabled 처리하고 열기를 막는다(채팅 입력 비활성 상태용). */
  disabled?: boolean;
}

// emoji-mart 기본 picker 대략 크기 — 뷰포트 clamp 계산용(정확치 않아도 화면 밖으로 안 나가게만).
const PICKER_W = 352;
const PICKER_H = 435;
const GAP = 6;

/**
 * emoji-mart 이모지 패널(본체) — 채팅 입력·메시지 반응이 **동일한 외형**을 공유하도록 추출.
 * Picker(미리보기·스킨톤 숨김, native set, 클래스 커스텀 이모지) + 클래스면 '이모지 추가' 바 +
 * 업로드 모달 + shadow-DOM 라운딩 플러시까지 포함한 완성형 패널. 위치/포털은 호출부가 담당.
 * onSelect는 native 이모지 또는 커스텀 이모지의 `:id:` 토큰 문자열을 받는다.
 */
export function EmojiMartPicker({ onSelect }: { onSelect: (value: string) => void }) {
  const { classId, items } = useCustomEmojiCtx();
  const { resolvedTheme } = useTheme();
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  // 모바일에선 피커를 더 작게(열 수·버튼·이모지 크기 축소) — 기본 크기는 좁은 화면에서 과하게 큼.
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 640px)');
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  const panelRef = useRef<HTMLDivElement>(null);

  // '이모지 추가' 바가 붙는 경우, emoji-mart 카드(shadow DOM #root)의 하단 라운드를 0으로 만들어
  // 바와 플러시 처리. CSS는 shadow DOM을 못 뚫으므로 shadowRoot에 style을 직접 주입한다.
  // Picker는 lazy 로드라 shadowRoot 생성까지 짧게 폴링한다.
  useEffect(() => {
    if (classId === null) return;
    let done = false;
    const inject = () => {
      if (done) return true;
      const pickerEl = panelRef.current?.querySelector('em-emoji-picker');
      const sr = pickerEl?.shadowRoot;
      if (sr?.querySelector('#root')) {
        const style = document.createElement('style');
        style.textContent = '#root{border-bottom-left-radius:0!important;border-bottom-right-radius:0!important}';
        sr.appendChild(style);
        done = true;
      }
      return done;
    };
    if (inject()) return;
    const iv = setInterval(() => { if (inject()) clearInterval(iv); }, 50);
    const to = setTimeout(() => clearInterval(iv), 3000);
    return () => { clearInterval(iv); clearTimeout(to); };
  }, [classId]);

  return (
    // Picker와 '이모지 추가' 바를 하나의 라운드 패널로 묶는다(emoji-picker-flush + globals.css).
    <div ref={panelRef} className={`overflow-hidden rounded-lg shadow-xl ${classId !== null ? 'emoji-picker-flush' : ''}`}>
      <Suspense fallback={<div className="bg-popover dark:bg-[rgb(21,22,23)] p-4 text-xs text-subtle-foreground">로딩...</div>}>
        <Picker
          onEmojiSelect={(emoji: { native?: string; id?: string; src?: string }) => {
            const value = emoji.native ? emoji.native : (emoji.id ? `:${emoji.id}:` : '');
            if (value) onSelect(value);
          }}
          theme={resolvedTheme === 'light' ? 'light' : 'dark'}
          locale="ko"
          previewPosition="none"
          skinTonePosition="none"
          set="native"
          perLine={isMobile ? 8 : 9}
          emojiButtonSize={isMobile ? 32 : 36}
          emojiSize={isMobile ? 20 : 24}
          custom={items.length > 0 ? [{
            id: 'campfire',
            name: '커스텀',
            emojis: items.map((e) => ({ id: e.name, name: e.name, keywords: [e.name], skins: [{ src: e.imageUrl }] })),
          }] : undefined}
        />
      </Suspense>
      {classId !== null && (
        <div className="flex justify-end border-t border-border-strong dark:border-white/10 bg-popover dark:bg-[rgb(21,22,23)] px-2 py-1.5">
          <button
            onClick={(e) => { e.stopPropagation(); setUploadModalOpen(true); }}
            className="rounded px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong"
          >
            ➕ 이모지 추가
          </button>
        </div>
      )}
      <CustomEmojiUploadModal isOpen={uploadModalOpen} onClose={() => setUploadModalOpen(false)} />
    </div>
  );
}

export function EmojiPickerButton({ onSelect, children, className, title, onOpenChange, disabled = false }: EmojiPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const setOpen = (next: boolean) => {
    if (disabled && next) return;
    setIsOpen(next);
    onOpenChange?.(next);
  };

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  // 버튼 위치 기준으로 뷰포트 안에 들어오게 fixed 좌표 계산(위 공간 있으면 위, 아니면 아래; 가로 clamp).
  useLayoutEffect(() => {
    if (!isOpen) return;
    const compute = () => {
      const btn = buttonRef.current?.getBoundingClientRect();
      if (!btn) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      // 모바일: 피커가 작아졌으니 추정치도 축소하고, 위로 펼칠 때 상단 헤더(약 56px)를 가리지 않게 top 하한을 둔다.
      const isMobile = vw <= 640;
      const pickerW = isMobile ? 288 : PICKER_W;
      const pickerH = isMobile ? 392 : PICKER_H;
      const topMin = isMobile ? 60 : GAP;
      const top = btn.top >= pickerH + GAP
        ? btn.top - pickerH - GAP            // 위에 공간 충분 → 위로
        : Math.min(btn.bottom + GAP, vh - pickerH - GAP); // 아니면 아래(넘치면 위로 당김)
      const left = Math.max(GAP, Math.min(btn.right - pickerW, vw - pickerW - GAP));
      setPos({ top: Math.max(topMin, top), left });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!isOpen)}
        disabled={disabled}
        className={className ?? 'rounded-md p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong transition-colors'}
        title={title ?? '반응 추가'}
        aria-label={title ?? '반응 추가'}
      >
        {children ?? <Smile size={14} />}
      </button>

      {isOpen && pos && createPortal(
        <>
          {/* 바깥 클릭 시 닫기 */}
          <div className="fixed inset-0 z-[200]" onClick={close} />
          <div className="fixed z-[201]" style={{ top: pos.top, left: pos.left }}>
            <EmojiMartPicker onSelect={(value) => { onSelect(value); setOpen(false); }} />
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
