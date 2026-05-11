'use client';

import { useMemo } from 'react';
import { generateHTML } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { useDailyPopup } from '@/hooks/useDailyPopup';

export function DailyPopupViewer({ classId }: { classId: string | null }) {
  const { data, markSeen } = useDailyPopup(classId);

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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="flex max-h-[85vh] w-[640px] max-w-[95vw] flex-col overflow-hidden rounded-lg bg-[#2c2e35] shadow-2xl">
        <header className="border-b border-[#202225] px-5 py-3">
          <h2 className="text-base font-semibold text-white">오늘의 공지</h2>
        </header>
        <div
          className="flex-1 overflow-y-auto px-5 py-4 prose prose-invert max-w-none text-sm"
          dangerouslySetInnerHTML={{ __html: html }}
        />
        <footer className="flex justify-end gap-2 border-t border-[#202225] px-5 py-3">
          <button
            onClick={() => void markSeen()}
            className="rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500"
          >
            확인
          </button>
        </footer>
      </div>
    </div>
  );
}
