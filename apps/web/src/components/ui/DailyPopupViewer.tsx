'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { generateHTML } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { useDailyPopup } from '@/hooks/useDailyPopup';

export function DailyPopupViewer({ classId }: { classId: string | null }) {
  const { data, markSeen } = useDailyPopup(classId);
  const [marking, setMarking] = useState(false);

  const dismiss = useCallback(async () => {
    setMarking(true);
    await markSeen();
    setMarking(false);
  }, [markSeen]);

  useEffect(() => {
    if (!data?.shouldShow) return;
    function handler(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        void dismiss();
      }
    }
    document.addEventListener('keydown', handler, true);
    return () => document.removeEventListener('keydown', handler, true);
  }, [data?.shouldShow, dismiss]);

  const html = useMemo(() => {
    if (!data?.popup?.contentJson) return '';
    try {
      return generateHTML(data.popup.contentJson as never, [StarterKit, Image]);
    } catch {
      return '';
    }
  }, [data]);

  if (!data?.shouldShow || !data.popup) return null;

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="daily-popup-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in">
      <div className="flex max-h-[85vh] w-[640px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-surface shadow-2xl">
        <header className="border-b border-border-strong px-5 py-4">
          <h2 id="daily-popup-title" className="text-lg font-semibold text-foreground-strong">오늘의 공지</h2>
        </header>
        <div
          className="daily-popup-viewer flex-1 overflow-y-auto px-5 py-4 text-sm text-foreground"
          dangerouslySetInnerHTML={{ __html: html }}
        />
        <footer className="flex justify-end gap-2 border-t border-border-strong px-5 py-3">
          <button
            onClick={() => void dismiss()}
            disabled={marking}
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            확인
          </button>
        </footer>
      </div>
    </div>
  );
}
