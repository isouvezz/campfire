'use client';

import { useEffect, useMemo, useState } from 'react';
import { Hash, Plus } from 'lucide-react';
import { generateHTML } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { isContentNonEmpty } from '@/lib/tiptap-validation';

interface Props {
  classId: string;
  className?: string;
  classDescription?: string | null;
  channelCount: number;
  canManage: boolean;
  onCreateChannel?: () => void;
}

interface PopupApiResponse {
  data: {
    popup: { enabled: boolean; contentJson: unknown } | null;
  };
}

export function ClassEmptyPlaceholder({ classId, className, classDescription, channelCount, canManage, onCreateChannel }: Props) {
  const [popupJson, setPopupJson] = useState<unknown>(null);
  const [popupEnabled, setPopupEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (channelCount > 0) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(`/api/v1/classes/${classId}/daily-popup`)
      .then((r) => (r.ok ? (r.json() as Promise<PopupApiResponse>) : null))
      .then((j) => {
        if (cancelled) return;
        const popup = j?.data?.popup ?? null;
        setPopupJson(popup?.contentJson ?? null);
        setPopupEnabled(popup?.enabled ?? false);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  const popupHTML = useMemo(() => {
    if (!popupJson) return '';
    if (!isContentNonEmpty(popupJson)) return '';
    try {
      return generateHTML(popupJson as never, [StarterKit, Image]);
    } catch {
      return '';
    }
  }, [popupJson]);

  const showPopup = popupEnabled && popupHTML.length > 0;

  return (
    <div className="h-full overflow-y-auto bg-canvas">
      <div className="flex min-h-full items-center justify-center px-6 py-12">
        <div className="w-full max-w-2xl">
          <header className="text-center">
            <h2 className="text-2xl font-semibold text-foreground-strong">{className ?? ''}</h2>
            {classDescription && <p className="mt-2 text-sm text-muted-foreground">{classDescription}</p>}
          </header>

          {!loading && showPopup && (
            <article
              className="daily-popup-viewer mt-8 rounded-xl border border-border-strong bg-surface-panel p-6 text-left text-sm leading-relaxed text-foreground"
              dangerouslySetInnerHTML={{ __html: popupHTML }}
            />
          )}

          {!loading && channelCount === 0 && (
            <div className="mt-8 flex flex-col items-center gap-3 rounded-xl border border-border-strong bg-surface-panel p-6">
              <div className="rounded-full bg-hover p-3">
                <Hash size={24} className="text-subtle-foreground" />
              </div>
              <p className="text-sm text-muted-foreground">아직 채널이 없습니다.</p>
              {canManage ? (
                <button
                  type="button"
                  onClick={onCreateChannel}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500"
                >
                  <Plus size={14} /> 채널 만들기
                </button>
              ) : (
                <p className="text-xs text-subtle-foreground">채널이 생성되면 알려드릴게요. 강사에게 문의하세요.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
