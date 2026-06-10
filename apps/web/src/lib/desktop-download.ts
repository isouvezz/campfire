// 데스크톱 앱 다운로드 — OS 감지/라벨/경로 단일 소스. 랜딩 DownloadButton과 인앱 GetAppModal이 공유.

export type DownloadTarget = 'mac-arm64' | 'mac-intel' | 'windows';
export type DownloadOS = 'mac' | 'windows' | 'mobile' | 'other';

export const DOWNLOAD_TARGETS: readonly DownloadTarget[] = ['mac-arm64', 'mac-intel', 'windows'];

export const DOWNLOAD_LABELS: Record<DownloadTarget, string> = {
  'mac-arm64': 'Apple Silicon Mac',
  'mac-intel': 'Intel Mac',
  windows: 'Windows',
};

/** 다운로드 라우트 — 서버가 OCI 최신 바이너리로 리다이렉트. */
export function downloadHref(target: DownloadTarget): string {
  return `/api/download/${target}`;
}

/** 브라우저 OS 감지. 모바일(iPadOS 데스크톱모드 포함)은 'mobile' — 데스크톱 다운로드 대상 아님. */
export function detectOS(): DownloadOS {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua) || /iPhone|iPad|iPod/.test(ua) || (/Mac/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)) return 'mobile';
  if (/Win/.test(ua)) return 'windows';
  if (/Mac/.test(ua)) return 'mac';
  return 'other'; // Linux·기타 — 설치 대상 모호
}

/** 감지 OS 기준 주 다운로드(없으면 null) — mac은 Apple Silicon을 기본 주 버전으로. */
export function primaryTarget(os: DownloadOS): DownloadTarget | null {
  if (os === 'windows') return 'windows';
  if (os === 'mac') return 'mac-arm64';
  return null; // mobile·other — 주 버전 자동선택 대신 목록 노출
}
