import type { ReactNode } from 'react';

export interface CustomEmojiEntry { url: string; mimeType: string; }

/** 문자열에서 :name: 토큰을 클래스 맵으로 이미지화. 미매칭/일반 텍스트는 문자열 유지. */
export function renderWithCustomEmoji(text: string, map: Map<string, CustomEmojiEntry>): ReactNode[] {
  if (!text) return [text];
  const parts = text.split(/(:[a-z0-9][a-z0-9_-]{1,30}:)/g);
  if (parts.length === 1) return [text];
  return parts.map((part, i) => {
    const m = /^:([a-z0-9][a-z0-9_-]{1,30}):$/.exec(part);
    const hit = m?.[1] !== undefined ? map.get(m[1]) : undefined;
    if (hit) {
      return (
        <img
          key={i}
          src={hit.url}
          alt={part}
          title={part}
          className="inline-block h-5 w-5 align-text-bottom"
          draggable={false}
        />
      );
    }
    return part;
  });
}
