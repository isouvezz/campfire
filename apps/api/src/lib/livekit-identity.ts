/**
 * LiveKit participant identity helper (apps/api 미러).
 *
 * 강의 룸에서 같은 userId가 2 device로 입장하면 identity가 2형식:
 *   - publisher: `userId`
 *   - viewer:    `userId:viewer-{nonce}`
 * 멀티디바이스 카메라 집계 등에서 identity → userId 매핑에 사용.
 * (apps/web/src/lib/livekit-identity.ts와 동일 규칙 — 앱 경계로 의도적 중복.)
 */

const VIEWER_MARKER = ':viewer-';

/** identity → 원본 userId 추출. publisher는 그대로, viewer는 prefix만. */
export function parseUserId(identity: string): string {
  const idx = identity.indexOf(VIEWER_MARKER);
  return idx === -1 ? identity : identity.slice(0, idx);
}

/** identity가 viewer 모드인지. */
export function isViewerIdentity(identity: string): boolean {
  return identity.includes(VIEWER_MARKER);
}
