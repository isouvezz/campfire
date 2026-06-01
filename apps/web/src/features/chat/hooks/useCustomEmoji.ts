'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CustomEmojiEntry } from '../lib/render-custom-emoji';

export interface CustomEmojiItem { id: string; name: string; imageUrl: string; mimeType: string; }

export function useCustomEmoji(classId: string | null) {
  const [items, setItems] = useState<CustomEmojiItem[]>([]);

  const load = useCallback(async () => {
    if (!classId) { setItems([]); return; }
    try {
      const res = await fetch(`/api/v1/classes/${classId}/custom-emoji`);
      if (res.ok) {
        const j = await res.json() as { data: { emojis: CustomEmojiItem[] } };
        setItems(j.data.emojis);
      }
    } catch { /* ignore */ }
  }, [classId]);

  useEffect(() => { void load(); }, [load]);

  // 등록/삭제 후 갱신 신호
  useEffect(() => {
    function onChanged() { void load(); }
    window.addEventListener('custom-emoji-changed', onChanged);
    return () => window.removeEventListener('custom-emoji-changed', onChanged);
  }, [load]);

  // map은 items 기준으로 안정화 (MarkdownContent memo 갱신 일관성)
  const map = useMemo(
    () => new Map<string, CustomEmojiEntry>(items.map((e) => [e.name, { url: e.imageUrl, mimeType: e.mimeType }])),
    [items],
  );

  return { items, map, reload: load };
}
