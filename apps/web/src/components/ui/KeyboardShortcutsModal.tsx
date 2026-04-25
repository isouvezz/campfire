'use client';

import { useEffect } from 'react';
import { X } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS = [
  {
    title: '일반',
    shortcuts: [
      { keys: ['⌘', 'K'], description: '메시지 검색' },
      { keys: ['?'], description: '키보드 단축키 도움말' },
      { keys: ['Esc'], description: '현재 패널 닫기' },
    ],
  },
  {
    title: '메시지',
    shortcuts: [
      { keys: ['Enter'], description: '메시지 전송' },
      { keys: ['Shift', 'Enter'], description: '줄바꿈' },
      { keys: ['↑'], description: '마지막 메시지 수정 (빈 입력란에서)' },
    ],
  },
  {
    title: '메시지 수정',
    shortcuts: [
      { keys: ['Enter'], description: '수정 저장' },
      { keys: ['Esc'], description: '수정 취소' },
    ],
  },
  {
    title: '서식',
    shortcuts: [
      { keys: ['⌘', 'B'], description: '굵게' },
      { keys: ['⌘', 'I'], description: '기울임' },
      { keys: ['⌘', 'Shift', 'X'], description: '취소선' },
      { keys: ['⌘', 'E'], description: '인라인 코드' },
    ],
  },
  {
    title: '이미지 뷰어',
    shortcuts: [
      { keys: ['+', '−'], description: '확대 / 축소' },
      { keys: ['R'], description: '회전' },
      { keys: ['0'], description: '리셋' },
      { keys: ['Esc'], description: '닫기' },
    ],
  },
];

export function KeyboardShortcutsModal({ isOpen, onClose }: KeyboardShortcutsModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="키보드 단축키"
        className="fixed left-1/2 top-1/2 z-50 w-full max-w-md max-h-[90vh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 animate-fade-in rounded-xl border border-[#202225] bg-[#313338] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#202225] px-5 py-3">
          <h2 className="text-sm font-semibold text-white">키보드 단축키</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4 space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{group.title}</h3>
              <div className="space-y-1.5">
                {group.shortcuts.map((shortcut) => (
                  <div key={shortcut.description} className="flex items-center justify-between py-1">
                    <span className="text-sm text-zinc-300">{shortcut.description}</span>
                    <div className="flex items-center gap-1">
                      {shortcut.keys.map((key, i) => (
                        <span key={i}>
                          {i > 0 && <span className="mx-0.5 text-[10px] text-zinc-600">+</span>}
                          <kbd className="inline-block min-w-[1.5rem] rounded bg-[#1e1f22] px-1.5 py-0.5 text-center text-[11px] text-zinc-400 border border-zinc-700/50">
                            {key}
                          </kbd>
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="border-t border-[#202225] px-5 py-2.5 text-center text-[10px] text-zinc-600">
          ? 키를 눌러 이 도움말을 다시 볼 수 있습니다
        </div>
      </div>
    </>
  );
}
