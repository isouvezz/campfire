import { MONITOR_CLIP_MIME_CANDIDATES } from '@campfire/shared';

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  for (const m of MONITOR_CLIP_MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

/**
 * stream의 영상만 ms 동안 녹화해 Blob 반환(오디오 미포함 — 마이크 누설 방지).
 * 컨테이너는 브라우저 지원에 따라 webm(데스크톱/안드로이드) 또는 기본값(iOS=mp4).
 * 비디오 트랙 없음·MediaRecorder 미지원·빈 청크·에러 → null(상위가 불가 보고).
 */
export async function recordStreamToWebm(
  stream: MediaStream,
  ms: number,
): Promise<{ blob: Blob; durationMs: number; mimeType: string } | null> {
  const videoTrack = stream.getVideoTracks()[0];
  if (!videoTrack) return null;
  if (typeof MediaRecorder === 'undefined') return null;
  // 영상 트랙만으로 새 스트림 구성 — 채팅 모드 captureStream에 섞인 마이크 오디오 배제.
  const videoOnly = new MediaStream([videoTrack]);
  const mimeType = pickMime();
  let rec: MediaRecorder;
  try {
    rec = mimeType ? new MediaRecorder(videoOnly, { mimeType }) : new MediaRecorder(videoOnly);
  } catch {
    return null;
  }
  const chunks: Blob[] = [];
  const startedAt = performance.now();

  return new Promise<{ blob: Blob; durationMs: number; mimeType: string } | null>((resolve) => {
    let settled = false;
    const finish = (v: { blob: Blob; durationMs: number; mimeType: string } | null): void => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    rec.onerror = () => finish(null);
    rec.onstop = () => {
      if (chunks.length === 0) { finish(null); return; }
      const type = rec.mimeType || mimeType || 'video/webm';
      finish({ blob: new Blob(chunks, { type }), durationMs: Math.round(performance.now() - startedAt), mimeType: type.split(';')[0] ?? 'video/webm' });
    };
    try { rec.start(); } catch { finish(null); return; }
    setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, ms);
    // 안전 그물 — 트랙이 중간에 끊겨 onstop이 안 오는 브라우저 대비(ms + 여유 후 강제 해제).
    setTimeout(() => finish(null), ms + 4000);
  });
}
