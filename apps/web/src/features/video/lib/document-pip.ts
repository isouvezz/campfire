'use client';

/**
 * Document Picture-in-Picture 스파이크 (TASK-6190).
 *
 * 구글밋처럼 브라우저 탭을 넘나들어도 떠 있는 PiP를 만들기 위한 최소 유틸.
 * Document PiP API(Chrome/Edge 116+)로 OS 레벨 항상-위 창을 열어 LiveKit 영상 트랙을 표시한다.
 * Safari/Firefox/모바일 미지원 → isDocumentPiPSupported로 가드하고 미지원 시 no-op.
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

let pipWindow: Window | null = null;

export function isDocumentPiPOpen(): boolean {
  return pipWindow !== null && !pipWindow.closed;
}

export function closeDocumentPiP(): void {
  if (pipWindow && !pipWindow.closed) pipWindow.close();
  pipWindow = null;
}

/**
 * Document PiP 창을 열고 LiveKit 트랙 1개 + 복귀 버튼을 렌더한다(스파이크: 단일 영상).
 * requestWindow는 사용자 활성화가 필요 — 버튼 클릭 또는 mediaSession enterpictureinpicture 핸들러에서 호출.
 */
export async function openDocumentPiP(opts: {
  track: MediaStreamTrack | null;
  label: string;
  onReturn: () => void;
}): Promise<boolean> {
  const api = getApi();
  if (!api) return false;
  if (isDocumentPiPOpen()) return true;

  let win: Window;
  try {
    win = await api.requestWindow({ width: 320, height: 200 });
  } catch {
    return false; // 활성화 없음/거부 등
  }
  pipWindow = win;

  const style = win.document.createElement('style');
  style.textContent = `
    *{margin:0;padding:0;box-sizing:border-box}
    body{background:#18181b;height:100vh;overflow:hidden;font-family:system-ui,sans-serif}
    .wrap{position:relative;width:100%;height:100%}
    video{width:100%;height:100%;object-fit:cover;background:#000}
    .back{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);
      display:flex;align-items:center;gap:6px;border:0;border-radius:9999px;
      background:rgba(0,0,0,.6);color:#fff;font-size:13px;font-weight:500;
      padding:7px 14px;cursor:pointer}
    .back:hover{background:rgba(0,0,0,.8)}
    .label{position:absolute;left:8px;top:8px;background:rgba(0,0,0,.55);
      color:#fff;font-size:11px;border-radius:6px;padding:2px 6px}
  `;
  win.document.head.appendChild(style);

  const wrap = win.document.createElement('div');
  wrap.className = 'wrap';

  const video = win.document.createElement('video');
  video.autoplay = true;
  video.muted = true;
  (video as HTMLVideoElement).playsInline = true;
  if (opts.track) video.srcObject = new MediaStream([opts.track]);
  wrap.appendChild(video);

  const labelEl = win.document.createElement('div');
  labelEl.className = 'label';
  labelEl.textContent = opts.label;
  wrap.appendChild(labelEl);

  const back = win.document.createElement('button');
  back.className = 'back';
  back.textContent = '캠프파이어로 돌아가기';
  back.onclick = () => {
    try { opts.onReturn(); } finally { closeDocumentPiP(); }
  };
  wrap.appendChild(back);

  win.document.body.appendChild(wrap);
  win.addEventListener('pagehide', () => { pipWindow = null; }, { once: true });
  return true;
}
