/**
 * LiveKit participant identity helper.
 *
 * 강의(class room)에서 같은 user.id가 2 device 동시 입장하는 시나리오(모바일=카메라, PC=시청)를
 * 지원하기 위해 identity를 2가지 형식으로 발급한다:
 *   - publisher: `userId`          (LiveKit unique 강제 — 1 device 제약)
 *   - viewer:    `userId:viewer-{nonce}` (canPublish:false, 무제한 device)
 *
 * 모든 LiveKit identity 사용처(dwell webhook, ParticipantsPanel, lecture-status 등)는
 * 본 helper를 통해 user 단위 매칭/판별을 수행해야 한다.
 *
 * spec: docs/superpowers/specs/2026-05-21-multi-device-viewer.md
 */

const VIEWER_MARKER = ':viewer-';

/** identity → 원본 userId 추출. publisher identity는 그대로, viewer는 prefix만. */
export function parseUserId(identity: string): string {
  const idx = identity.indexOf(VIEWER_MARKER);
  return idx === -1 ? identity : identity.slice(0, idx);
}

/** identity가 viewer 모드인지. */
export function isViewerIdentity(identity: string): boolean {
  return identity.includes(VIEWER_MARKER);
}

/**
 * 신규 viewer identity 생성. nonce는 randomUUID 또는 Math.random 기반.
 * 같은 userId여도 호출마다 다른 identity가 발급되어 multi-device 가능.
 */
export function buildViewerIdentity(userId: string): string {
  const nonce = (typeof crypto !== 'undefined' && 'randomUUID' in crypto)
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return `${userId}${VIEWER_MARKER}${nonce}${Date.now().toString(36)}`;
}
