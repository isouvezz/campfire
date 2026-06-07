'use client';

import { useEffect, useRef, useState } from 'react';

interface OgData {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
  favicon: string | null;
}

// 컴포넌트 레벨 캐시 (중복 fetch 방지, TTL 30분, 최대 200개)
const CACHE_MAX = 200;
const CACHE_TTL = 30 * 60 * 1000;
const previewCache = new Map<string, { data: OgData | null; expiresAt: number }>();
// 진행 중인 요청 추적 (동일 URL 중복 fetch 방지)
const inFlightRequests = new Map<string, Promise<OgData | null>>();

function getCached(url: string): OgData | null | undefined {
  const entry = previewCache.get(url);
  if (!entry) return undefined;
  if (entry.expiresAt < Date.now()) { previewCache.delete(url); return undefined; }
  return entry.data;
}

function setCache(url: string, data: OgData | null) {
  previewCache.set(url, { data, expiresAt: Date.now() + CACHE_TTL });
  // LRU eviction: 오래된 항목 제거
  if (previewCache.size > CACHE_MAX) {
    const first = previewCache.keys().next().value;
    if (first !== undefined) previewCache.delete(first);
  }
}

/** 메시지 텍스트에서 첫 번째 URL 추출 */
export function extractFirstUrl(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"')\]]+/);
  return match ? match[0] : null;
}

interface LinkPreviewProps {
  url: string;
}

export function LinkPreview({ url }: LinkPreviewProps) {
  const [data, setData] = useState<OgData | null>(getCached(url) ?? null);
  const [loaded, setLoaded] = useState(getCached(url) !== undefined);

  useEffect(() => {
    const cached = getCached(url);
    if (cached !== undefined) {
      setData(cached);
      setLoaded(true);
      return;
    }

    let cancelled = false;

    // 이미 같은 URL을 fetch 중이면 그 결과를 기다림
    const existing = inFlightRequests.get(url);
    if (existing) {
      existing.then((og) => {
        if (!cancelled) {
          setData(og);
          setLoaded(true);
        }
      });
      return () => { cancelled = true; };
    }

    const controller = new AbortController();

    const promise = fetch(`/api/v1/unfurl?url=${encodeURIComponent(url)}`, { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        const og = json?.data as OgData | undefined;
        setCache(url, og ?? null);
        return og ?? null;
      })
      .catch((e) => {
        if (e instanceof DOMException && e.name === 'AbortError') return null;
        setCache(url, null);
        return null;
      })
      .finally(() => {
        inFlightRequests.delete(url);
      });

    inFlightRequests.set(url, promise);

    promise.then((og) => {
      if (!cancelled) {
        setData(og);
        setLoaded(true);
      }
    });

    return () => {
      cancelled = true;
      // 이 컴포넌트가 유일한 요청자인 경우에만 abort
      if (!previewCache.has(url) && inFlightRequests.get(url) === promise) {
        controller.abort();
        inFlightRequests.delete(url);
      }
    };
  }, [url]);

  // 프리뷰 로드 완료 시 스크롤 조정 요청
  const notifiedRef = useRef(false);
  useEffect(() => {
    if (loaded && data && (data.title || data.description) && !notifiedRef.current) {
      notifiedRef.current = true;
      // 렌더링 후 스크롤 조정
      requestAnimationFrame(() => {
        window.dispatchEvent(new Event('link-preview-loaded'));
      });
    }
  }, [loaded, data]);

  // 로드 중 — skeleton placeholder로 height reserve (CLS 방지)
  if (!loaded) {
    return (
      <div
        className="mt-1.5 flex max-w-md overflow-hidden rounded-lg border border-control/50 bg-hover/30 animate-pulse"
        aria-hidden="true"
      >
        <div className="w-1 shrink-0 bg-control/60" />
        <div className="flex flex-1 gap-3 p-3 min-w-0">
          <div className="flex-1 min-w-0 space-y-2">
            <div className="h-3 w-16 rounded bg-control/60" />
            <div className="h-4 w-3/4 rounded bg-control/60" />
            <div className="h-3 w-full rounded bg-control/60" />
          </div>
          <div className="h-16 w-16 shrink-0 rounded bg-control/60" />
        </div>
      </div>
    );
  }

  if (!data || (!data.title && !data.description)) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-1.5 flex max-w-md overflow-hidden rounded-lg border border-control/50 bg-hover/50 transition-colors hover:bg-hover"
    >
      {/* 왼쪽 색상 바 */}
      <div className="w-1 shrink-0 bg-control-strong" />

      <div className="flex flex-1 gap-3 p-3 min-w-0">
        <div className="flex-1 min-w-0">
          {/* 사이트 이름 */}
          {data.siteName && (
            <div className="flex items-center gap-1.5 mb-1">
              {data.favicon && (
                <img
                  src={data.favicon}
                  alt=""
                  className="h-3.5 w-3.5 rounded-sm"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                />
              )}
              <span className="text-[11px] text-subtle-foreground">{data.siteName}</span>
            </div>
          )}

          {/* 제목 */}
          {data.title && (
            <h4 className="text-sm font-medium text-blue-700 dark:text-blue-400 line-clamp-1">{data.title}</h4>
          )}

          {/* 설명 */}
          {data.description && (
            <p className="mt-0.5 text-xs text-subtle-foreground line-clamp-2">{data.description}</p>
          )}
        </div>

        {/* 썸네일 이미지 */}
        {data.image && (
          <img
            src={data.image}
            alt=""
            className="h-16 w-16 shrink-0 rounded object-cover"
            onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
          />
        )}
      </div>
    </a>
  );
}
