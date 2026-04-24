import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';

interface OgData {
  url: string;
  title: string | null;
  description: string | null;
  image: string | null;
  siteName: string | null;
  favicon: string | null;
}

// 간단한 인메모리 캐시 (TTL 10분)
const cache = new Map<string, { data: OgData; expiresAt: number }>();
const CACHE_TTL = 10 * 60 * 1000;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'");
}

function extractOgTag(html: string, property: string): string | null {
  // og:property 또는 name=property
  const ogRegex = new RegExp(`<meta[^>]+(?:property|name)=["']${property}["'][^>]+content=["']([^"']+)["']`, 'i');
  const match = html.match(ogRegex);
  if (match) return match[1] ?? null;

  // content가 먼저 오는 경우
  const reverseRegex = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${property}["']`, 'i');
  const reverseMatch = html.match(reverseRegex);
  return reverseMatch ? reverseMatch[1] ?? null : null;
}

function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
  return match ? match[1]?.trim() ?? null : null;
}

function extractFavicon(url: string, html: string): string | null {
  const iconMatch = html.match(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]+href=["']([^"']+)["']/i);
  if (iconMatch?.[1]) {
    const href = iconMatch[1];
    if (href.startsWith('http')) return href;
    if (href.startsWith('//')) return `https:${href}`;
    const base = new URL(url);
    return `${base.origin}${href.startsWith('/') ? '' : '/'}${href}`;
  }
  // fallback: /favicon.ico
  try {
    const base = new URL(url);
    return `${base.origin}/favicon.ico`;
  } catch {
    return null;
  }
}

/**
 * GET /api/v1/unfurl?url=... — URL의 OG 메타데이터 추출
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const url = req.nextUrl.searchParams.get('url');
  if (!url) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'URL required' } }, { status: 400 });
  }

  // URL 유효성 검사
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid URL' } }, { status: 400 });
  }

  // SSRF 방어: 프로토콜 제한 + 내부 IP 차단
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Only HTTP/HTTPS URLs allowed' } }, { status: 400 });
  }
  const hostname = parsed.hostname;
  const isPrivateIp = /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.|169\.254\.|::1|localhost|fc00:|fd00:)/i.test(hostname);
  if (isPrivateIp) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Internal URLs not allowed' } }, { status: 400 });
  }

  // 캐시 확인
  const cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ data: cached.data });
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);

    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Campfire/1.0 (Link Preview Bot)',
        'Accept': 'text/html',
      },
    });
    clearTimeout(timeout);

    // 리다이렉트 후 최종 URL도 내부 IP인지 확인
    if (res.url !== url) {
      try {
        const finalUrl = new URL(res.url);
        const finalHost = finalUrl.hostname;
        if (/^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|0\.|169\.254\.|::1|localhost|fc00:|fd00:)/i.test(finalHost)) {
          return NextResponse.json({ data: { url, title: null, description: null, image: null, siteName: null, favicon: null } });
        }
      } catch { /* ignore parse error */ }
    }

    if (!res.ok) {
      return NextResponse.json({ data: { url, title: null, description: null, image: null, siteName: null, favicon: null } });
    }

    // 최대 50KB만 읽기 (메타 태그는 보통 head에 있으므로 충분)
    const reader = res.body?.getReader();
    if (!reader) {
      return NextResponse.json({ data: { url, title: null, description: null, image: null, siteName: null, favicon: null } });
    }

    let html = '';
    const decoder = new TextDecoder();
    let done = false;
    const readStart = Date.now();
    while (!done && html.length < 50000) {
      if (Date.now() - readStart > 5000) { reader.cancel().catch(() => {}); break; } // 읽기 타임아웃
      const chunk = await reader.read();
      done = chunk.done;
      if (chunk.value) html += decoder.decode(chunk.value, { stream: true });
    }
    reader.cancel().catch(() => {});

    const rawTitle = extractOgTag(html, 'og:title') ?? extractTitle(html);
    const rawDesc = extractOgTag(html, 'og:description') ?? extractOgTag(html, 'description');
    const rawSiteName = extractOgTag(html, 'og:site_name');

    const ogData: OgData = {
      url,
      title: rawTitle ? decodeHtmlEntities(rawTitle) : null,
      description: rawDesc ? decodeHtmlEntities(rawDesc) : null,
      image: extractOgTag(html, 'og:image'),
      siteName: rawSiteName ? decodeHtmlEntities(rawSiteName) : null,
      favicon: extractFavicon(url, html),
    };

    // 캐시 저장
    cache.set(url, { data: ogData, expiresAt: Date.now() + CACHE_TTL });

    // 오래된 캐시 정리 (100개 이상이면)
    if (cache.size > 100) {
      const now = Date.now();
      for (const [key, val] of cache) {
        if (val.expiresAt < now) cache.delete(key);
      }
    }

    return NextResponse.json({ data: ogData });
  } catch {
    return NextResponse.json({ data: { url, title: null, description: null, image: null, siteName: null, favicon: null } });
  }
});
