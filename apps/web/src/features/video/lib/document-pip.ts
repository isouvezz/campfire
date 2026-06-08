'use client';

/**
 * Document Picture-in-Picture (TASK-6190).
 *
 * 구글밋처럼 브라우저 탭을 넘나들어도 떠 있는 PiP. Document PiP API(Chrome/Edge 116+)로
 * OS 레벨 항상-위 창을 열고, 호출측이 React를 portal로 렌더한다(영상 + 컨트롤).
 * Safari/Firefox/모바일 미지원 → isDocumentPiPSupported로 가드, 미지원 시 기존 인앱 PiP 폴백.
 */

interface DocumentPiPApi {
  requestWindow(opts?: { width?: number; height?: number }): Promise<Window>;
  window: Window | null;
}

function getApi(): DocumentPiPApi | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { documentPictureInPicture?: DocumentPiPApi }).documentPictureInPicture ?? null;
}

export function isDocumentPiPSupported(): boolean {
  return getApi() !== null;
}

/** 메인 문서의 스타일시트를 PiP 창에 복제 — Tailwind 클래스가 PiP 안에서도 적용되게. */
function copyStyles(dest: Document): void {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const cssText = Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
      const style = dest.createElement('style');
      style.textContent = cssText;
      dest.head.appendChild(style);
    } catch {
      // cross-origin 등 cssRules 접근 불가 → link로 연결.
      if (sheet.href) {
        const link = dest.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        dest.head.appendChild(link);
      }
    }
  }
}

/**
 * PiP 창을 연다(사용자 활성화 필요 — 버튼/ mediaSession enterpictureinpicture 핸들러에서 호출).
 * 스타일 복제까지 마친 Window를 반환. 미지원/거부 시 null.
 */
export async function requestPiPWindow(opts?: { width?: number; height?: number }): Promise<Window | null> {
  const api = getApi();
  if (!api) return null;
  try {
    const win = await api.requestWindow({ width: opts?.width ?? 360, height: opts?.height ?? 232 });
    copyStyles(win.document);
    win.document.body.style.margin = '0';
    win.document.body.style.background = '#000';
    return win;
  } catch {
    return null;
  }
}
