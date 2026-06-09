// Pure helpers extracted from VideoRoom.tsx so handRaised attribute parsing,
// PiP position clamping, PiP default placement, screen-share visibility,
// pinned-track matching, grid pagination, ConnectionBanner messages, and
// permission-error messages can be unit-tested without React, LiveKit, or
// window globals.
//
// Why: VideoRoom는 1200+ 라인 컴포넌트라 인라인 유틸이 늘면 리뷰가 어렵고, PiP 좌표 보정과
// handRaised 속성 파싱은 boundary 케이스(빈 문자열, NaN timestamp, 음수 좌표, 작은 viewport)에서
// 사용자가 즉시 체감하는 버그(손 든 학생이 안 보이거나 PiP가 viewport 밖으로 사라짐)로 이어진다.
// 그래서 좌표/속성 변환은 _lib에 모아 boundary를 명시적으로 테스트한다. 같은 이유로 screen-share
// race(`isSubscribed=undefined` 잠시 잡힘), pin 매칭(identity+source 쌍 비교), 그리드 페이지 클램프,
// 연결 상태→배너 문구, 미디어 권한 에러→사용자 안내 매핑도 분기마다 회귀가 발생할 수 있어
// _lib에서 명시적으로 검증한다.
import type { PipPosition } from '@/lib/media-settings';

export interface Viewport {
  width: number;
  height: number;
}

/** PiP 드래그 임계값(px) — 이 이하의 움직임은 클릭으로 처리해 우발적 미세 드래그를 차단. */
export const PIP_DRAG_THRESHOLD = 4;

/** PiP를 viewport 가장자리에서 띄울 기본 여백(px) — clamp/default 위치 모두 동일. */
export const PIP_VIEWPORT_MARGIN = 8;

/** PiP 절대 최소 가로폭(px) — 명시 min 미전달 시의 하한. */
export const PIP_MIN_WIDTH = 240;

/** PiP 최대 가로폭 = 뷰포트 너비의 이 비율 — 화면을 다 덮지 않도록 제한. */
export const PIP_MAX_WIDTH_RATIO = 0.9;

/** PiP 기본(=최소) 가로폭 — 모바일 192 / 데스크탑 320. 자유 리사이즈의 하한으로도 사용. */
export function pipDefaultWidth(viewport: Viewport): number {
  return viewport.width < 640 ? 192 : 320;
}

/** PiP 가로폭을 [min, viewport*ratio] 범위로 보정. */
export function clampPipWidth(
  width: number,
  viewport: Viewport,
  min: number = PIP_MIN_WIDTH,
  ratio: number = PIP_MAX_WIDTH_RATIO,
): number {
  const max = Math.max(min, viewport.width * ratio);
  return Math.round(Math.max(min, Math.min(max, width)));
}

/**
 * handRaised attribute(LiveKit participant attribute) → 손 든 상태 여부.
 *
 * - undefined / 빈 문자열 / 'false' 문자열 → false (손 안 든 상태)
 * - 그 외(timestamp string '1716000000000', 'true' 등) → true
 *
 * 'false' 리터럴을 별도로 거른 이유: attribute는 string-only라 unset 대신 'false'로
 * 명시적 종료 신호를 보내는 클라이언트가 있고, 이 경우도 손 안 든 상태로 취급한다.
 */
export function isHandRaised(value: string | undefined): boolean {
  return !!value && value !== 'false';
}

/**
 * 손 든 시점(ms) — 큐에서 오래된 순으로 정렬할 때 사용.
 *
 * - 손 안 든 상태 → +Infinity (정렬 시 가장 뒤)
 * - 'true' 같은 비-숫자 → 0 (가장 앞 — legacy client 안전망)
 * - 정상 숫자 timestamp → 그대로 반환
 *
 * +Infinity 사용은 손 안 든 참가자를 정렬 결과 끝에 모아두기 위함이고, 0은 timestamp가
 * 누락된 legacy client를 가장 먼저 처리하도록 보수적 우선순위를 준다.
 */
export function handRaisedAt(value: string | undefined): number {
  if (!isHandRaised(value)) return Number.POSITIVE_INFINITY;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * PiP 좌표를 viewport 안으로 보정 — 드래그 중·창 리사이즈 후 PiP가 viewport 밖으로
 * 사라지지 않도록 [margin, viewport - elementSize - margin] 범위로 clamp.
 *
 * `window` 의존을 제거하기 위해 viewport와 margin을 인자로 받는다 — 단위 테스트에서는 임의의
 * viewport 크기를 그대로 주입할 수 있다. element가 viewport보다 크면(저해상도/거대 PiP) clamp
 * 결과가 음수가 될 수 있는데, 그 경우 `margin`을 우선해 element 좌상단이 viewport 안에 남도록
 * 한다(아래 `Math.min(... , p.x)` → `Math.max(margin, ...)` 순서가 그 의미).
 */
export function clampPipPosition(
  p: PipPosition,
  elementWidth: number,
  elementHeight: number,
  viewport: Viewport,
  margin: number = PIP_VIEWPORT_MARGIN,
): PipPosition {
  return {
    x: Math.max(margin, Math.min(viewport.width - elementWidth - margin, p.x)),
    y: Math.max(margin, Math.min(viewport.height - elementHeight - margin, p.y)),
  };
}

/**
 * PiP 초기 위치 — 우측 하단 corner. 사용자 저장 위치가 없을 때만 사용.
 *
 * margin은 clamp의 기본 8px와 별개로, 첫 진입에서는 16px로 살짝 떨어뜨려 다른 UI 칩과의
 * 시각적 간격을 확보한다(기존 인라인 코드의 의도 그대로). 호출 측에서 override 가능.
 */
/** 모바일 기본 PiP를 상단에서 띄울 오프셋(px) — 헤더 아래, 하단 채팅 입력창 회피. */
export const PIP_MOBILE_TOP_OFFSET = 64;

export function getPipDefaultPosition(
  elementWidth: number,
  elementHeight: number,
  viewport: Viewport,
  margin = 16,
): PipPosition {
  // 모바일(<640): 우상단 — 하단 채팅 입력창(전송 버튼)을 가리지 않도록(카메라 PiP와 동일 방향).
  // 데스크톱: 우하단(기존 동작 유지).
  const isMobile = viewport.width < 640;
  return {
    x: viewport.width - elementWidth - margin,
    y: isMobile ? PIP_MOBILE_TOP_OFFSET : viewport.height - elementHeight - margin,
  };
}

/**
 * 드래그 임계값 도달 여부 — 시작 좌표로부터의 (dx, dy) 절대값이 임계 이상이면 true.
 *
 * onPointerMove 안에서 `Math.abs(dx) < THRESHOLD && Math.abs(dy) < THRESHOLD`로 두 번 평가하던
 * 인라인을 헬퍼로 모은다 — '클릭 vs 드래그' 판정의 단일 source.
 */
export function exceedsDragThreshold(dx: number, dy: number, threshold: number = PIP_DRAG_THRESHOLD): boolean {
  return Math.abs(dx) >= threshold || Math.abs(dy) >= threshold;
}

/** LiveKit `Track.Source.ScreenShare` 값과 일치하는 string literal — _lib는 livekit-client에
 *  의존하지 않도록 inline 보유하되, 호출 측에서 enum 값을 그대로 넘기면 그 값을 사용. */
export const VIDEO_SCREEN_SHARE_SOURCE = 'screen_share';

/** 스크린 공유 트랙 가시성 입력 — 필요한 필드만 픽해 livekit-client 타입에 결합되지 않게 한다. */
export interface ScreenShareVisibilityInput {
  source: string;
  publication?: { isSubscribed?: boolean };
  participant: { isLocal: boolean };
}

/**
 * 스크린 공유 트랙 중 실제로 화면에 띄울 가치가 있는 것만 — 본인이 publish 중이거나
 * 원격에서 subscribe 됐을 때.
 *
 * Local publish는 `publication.isSubscribed`가 `undefined`이므로 `participant.isLocal`로
 * 별도 판정해야 한다. ScreenShare가 막 시작/종료되는 race 구간에서 useTracks가 잠깐
 * `isSubscribed=undefined`인 ScreenShare 트랙을 반환할 수 있고, 그대로 그리드에 그리면
 * 검은 빈 타일이 보였다가 사라진다 — 이 함수가 회귀 단일 source.
 */
export function isVisibleScreenShareTrack<T extends ScreenShareVisibilityInput>(
  track: T,
  screenShareSource: string = VIDEO_SCREEN_SHARE_SOURCE,
): boolean {
  if (track.source !== screenShareSource) return false;
  if (!track.publication) return false;
  return track.participant.isLocal || track.publication.isSubscribed === true;
}

/** 사용자가 큰 화면으로 고정한 트랙 — `null`이면 핀 없음. identity + source 쌍으로
 *  동일인의 카메라/화면공유를 구분(같은 사람 두 트랙을 동시에 핀할 수 없음). */
export interface PinnedTrackRef {
  identity: string;
  source: string;
}

/**
 * 핀 매칭 — `pinned`가 null이면 항상 false, 아니면 `identity + source` 둘 다 일치할 때만 true.
 *
 * Why: 한 참가자가 카메라+화면공유를 동시에 publish하는 상황이 흔해(강의 중 슬라이드 공유),
 * identity만으로 비교하면 화면공유 핀 상태에서 카메라 타일도 같이 ring이 도드라져
 * 사용자가 어떤 트랙이 핀됐는지 헷갈린다. source까지 비교해야 정확.
 */
export function isPinnedTrackMatch(
  pinned: PinnedTrackRef | null,
  candidate: { identity: string; source: string } | undefined,
): boolean {
  if (!pinned || !candidate) return false;
  return pinned.identity === candidate.identity && pinned.source === candidate.source;
}

export interface GridPageMetrics {
  totalPages: number;
  safePage: number;
  start: number;
  end: number;
}

/**
 * 그리드 페이지네이션 — `totalCount`, `itemsPerPage`, `requestedPage`로 안전한 슬라이스 윈도우를 계산.
 *
 * - `totalPages`는 `Math.ceil(totalCount / itemsPerPage)` (0개면 0)
 * - `safePage`는 `[0, totalPages - 1]` 범위로 클램프 (totalPages=0이면 0)
 * - `start`, `end`는 `Array.slice(start, end)`에 그대로 사용 (end는 exclusive, totalCount 초과 안 함)
 *
 * Why: 인라인으로 `Math.min(currentPage, Math.max(0, totalPages - 1))`을 두 번 계산하던 코드가
 * 참가자 수가 줄어 totalPages가 작아진 직후 한 프레임 동안 빈 페이지가 그려지는 회귀를 만들었다.
 * 단일 helper로 모아 boundary(0, exact-multiple, 1 over, requestedPage 음수)를 회귀로 고정.
 */
export function getGridPageMetrics(
  totalCount: number,
  itemsPerPage: number,
  requestedPage: number,
): GridPageMetrics {
  if (itemsPerPage <= 0) {
    return { totalPages: 0, safePage: 0, start: 0, end: 0 };
  }
  const safeTotal = Math.max(0, Math.floor(totalCount));
  const totalPages = Math.ceil(safeTotal / itemsPerPage);
  const upperBound = Math.max(0, totalPages - 1);
  const safePage = Math.min(Math.max(0, Math.floor(requestedPage)), upperBound);
  const start = safePage * itemsPerPage;
  const end = Math.min(start + itemsPerPage, safeTotal);
  return { totalPages, safePage, start, end };
}

/**
 * STT 송신용 마이크 트랙 결정 — 마이크가 enabled(=unmute)이고 실제 트랙이 있을 때만 반환.
 *
 * mute / 미발행이면 null → useStt가 idle 유지 → WS·AudioContext를 만들지 않는다.
 * "학생이 입장만 해도 소켓이 붙어 메모리 부하"를 막는 핵심 게이트의 단일 source:
 * 입장 직후엔 마이크가 off라 micEnabled=false → null → 연결 0. unmute하는 순간에만 트랙이
 * 흘러 연결되고, 다시 mute하면 트랙이 null이 되어 useStt cleanup으로 WS가 닫힌다.
 */
export function resolveSttMicTrack(input: {
  micEnabled: boolean;
  track: MediaStreamTrack | null | undefined;
}): MediaStreamTrack | null {
  return input.micEnabled ? (input.track ?? null) : null;
}

/** 공유화면 오디오를 마이크와 다른 화자로 구분하기 위한 participant_id suffix. */
export const STT_SCREEN_PARTICIPANT_SUFFIX = '__screen';

/**
 * 공유화면 오디오용 participant_id — `{identity}__screen`.
 * vosk 서버는 participant_id로 화자를 분리 저장하므로, 강사 마이크와 공유화면 오디오가
 * 같은 사람(identity)이라도 별도 화자로 JSON에 기록되게 한다.
 */
export function sttScreenParticipantId(identity: string): string {
  return `${identity}${STT_SCREEN_PARTICIPANT_SUFFIX}`;
}

/** ConnectionBanner가 표시할 안내 정보 — 메시지 + 사용자에게 회복 불가 신호인지 여부. */
export interface ConnectionBannerInfo {
  message: string;
  isError: boolean;
}

/**
 * LiveKit `ConnectionState`(string enum) → ConnectionBanner 표시 정보.
 *
 * - `connected` → null (배너 미표시)
 * - `connecting` → "연결 중…" (이벤트 진행 중, 일반 정보 톤)
 * - `reconnecting` / `signalReconnecting` → 자동 재연결 중 안내
 * - `disconnected` → 자동 재연결 시도가 끝난 상태이므로 회복 불가 톤(빨강)으로 새로고침 안내
 * - 그 외(미래 enum 추가 등) → 보수적 fallback "연결 상태 확인 중…"
 *
 * 이전 버그: `disconnected`에서 null을 반환해 사용자가 끊김을 인지 못하던 케이스가 있었다.
 * 그래서 이 helper는 명시적으로 disconnected를 error 톤으로 분리한다.
 */
export function getConnectionBannerInfo(state: string): ConnectionBannerInfo | null {
  if (state === 'connected') return null;
  if (state === 'connecting') {
    return { message: '연결 중…', isError: false };
  }
  if (state === 'reconnecting' || state === 'signalReconnecting') {
    return { message: '연결이 끊겼습니다. 자동 재연결 중…', isError: false };
  }
  if (state === 'disconnected') {
    return { message: '연결이 끊겼습니다. 페이지를 새로고침해주세요.', isError: true };
  }
  return { message: '연결 상태 확인 중…', isError: false };
}

/**
 * `LiveKitRoom.onError` 콜백이 받는 Error → 사용자 권한 안내 메시지(없으면 null).
 *
 * `NotAllowedError`(name) 또는 메시지에 permission/denied/allow 포함 → 권한 거부 안내.
 * `NotFoundError`(name) 또는 메시지에 not found/no device 포함 → 장치 미발견 안내.
 * 그 외(transport 에러 등) → null (배너로는 노출하지 않음 — LiveKit 자체 재연결 로직에 위임).
 */
export function getMediaPermissionMessageFromError(err: { name?: string; message?: string }): string | null {
  const name = err.name ?? '';
  const msg = err.message ?? '';
  if (name === 'NotAllowedError' || /permission|denied|allow/i.test(msg)) {
    return '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.';
  }
  if (name === 'NotFoundError' || /not found|no device/i.test(msg)) {
    return '카메라·마이크 장치를 찾을 수 없습니다. 연결 상태를 확인해 주세요.';
  }
  return null;
}

/**
 * `LiveKitRoom.onMediaDeviceFailure` 콜백이 받는 failure 식별자(또는 undefined) → 안내 메시지.
 *
 * `'PermissionDenied'` → 권한 거부, `'NotFound'` → 장치 없음, `'DeviceInUse'` → 다른 앱 점유.
 * 그 외 / undefined → null (조용히 무시 — LiveKit이 onError로도 같은 사건을 내는 경우가 있음).
 */
export function getMediaPermissionMessageFromFailure(failure: string | undefined): string | null {
  if (failure === 'PermissionDenied') {
    return '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.';
  }
  if (failure === 'NotFound') {
    return '카메라·마이크 장치를 찾을 수 없습니다.';
  }
  if (failure === 'DeviceInUse') {
    return '다른 앱이 카메라·마이크를 사용 중입니다.';
  }
  return null;
}

/** ParticipantsPanel용 최소 형태 — livekit-client `Participant`와 구조적으로 호환되는 필드만 픽. */
export interface PanelParticipant {
  isLocal: boolean;
  identity: string;
  name?: string;
  attributes?: Record<string, string>;
}

/**
 * 참가자 패널 정렬 — 본인 맨 위, 그 외에는 이름 가나다(ko)순. (TASK-6204)
 *
 * `name`이 비어 있으면 `identity`를 폴백으로 사용. 본인을 맨 위에 고정해 mute 토글 같은
 * 셀프 액션 접근성을 일정하게 유지하고, 나머지는 미참가 명단과 동일한 가나다('ko') 순으로
 * 정렬해 명단 탐색을 예측 가능하게 한다. (이전엔 손 든 사람을 위로 띄웠으나 패널 명단에선 제외.)
 */
export function sortParticipantsForPanel<T extends PanelParticipant>(participants: readonly T[]): T[] {
  return [...participants].sort((a, b) => {
    if (a.isLocal) return -1;
    if (b.isLocal) return 1;
    return (a.name ?? a.identity).localeCompare(b.name ?? b.identity, 'ko');
  });
}

/** 프로필 팝업 너비(px) — Tailwind w-72 (= 18rem * 16px). 값 변경 시 클래스도 같이 변경. */
export const PARTICIPANT_POPUP_WIDTH_PX = 288;

/** 팝업과 viewport 가장자리 사이 최소 여백(px). */
export const PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX = 8;

/** 팝업과 클릭한 row 사이 가로 간격(px) — row 왼쪽에 띄울 때 살짝 떨어뜨려 시각 분리. */
export const PARTICIPANT_POPUP_GAP_PX = 8;

export interface ParticipantRowRect {
  left: number;
  top: number;
}

export interface ParticipantPopupPosition {
  x: number;
  y: number;
}

/**
 * ParticipantsPanel(우측 사이드바)에서 클릭한 row 기준으로 프로필 팝업을 row 왼쪽에 배치.
 *
 * - 가로: `rect.left - popupWidth - gap` (row 왼쪽으로 띄움). viewport 좌측을 넘으면 margin으로 클램프.
 * - 세로: `rect.top` (row 상단 정렬). viewport 상단을 넘으면 margin으로 클램프.
 *
 * Why: 패널이 viewport 우측이라 팝업을 오른쪽에 띄우면 잘려 나간다. 음수 좌표(좁은 viewport)
 * 가 그대로 들어가면 popup이 viewport 밖으로 사라지고, 사용자가 닫을 수도 없게 된다.
 * 이 helper가 회귀 단일 source — 인라인 인스턴스를 두지 않는다.
 */
export function getParticipantPopupPosition(
  rect: ParticipantRowRect,
  options?: { popupWidth?: number; viewportMargin?: number; gap?: number },
): ParticipantPopupPosition {
  const popupWidth = options?.popupWidth ?? PARTICIPANT_POPUP_WIDTH_PX;
  const margin = options?.viewportMargin ?? PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX;
  const gap = options?.gap ?? PARTICIPANT_POPUP_GAP_PX;
  return {
    x: Math.max(margin, rect.left - popupWidth - gap),
    y: Math.max(margin, rect.top),
  };
}

/** ParticipantsPanel 멤버 인덱스용 최소 형태 — `userId` 키 1개로 인덱싱. */
export interface MemberLike {
  userId: string;
}

/**
 * 멤버 배열 → userId 기준 Record. 같은 userId가 두 번 들어오면 마지막 항목이 승.
 *
 * fetch 응답 array를 popup 조회용 lookup table로 변환하는 단일 source.
 */
export function mapMembersByUserId<T extends MemberLike>(members: readonly T[]): Record<string, T> {
  const map: Record<string, T> = {};
  for (const m of members) map[m.userId] = m;
  return map;
}

/** 멤버 fetch가 아직 완료되지 않았거나 참가자가 클래스 멤버가 아닐 때 popup이 사용할 기본 role. */
export const DEFAULT_PARTICIPANT_ROLE = 'STUDENT';

/** BreakoutPanel 룸 수 입력 boundary — 2 ≤ count ≤ 20. */
export const BREAKOUT_ROOM_COUNT_MIN = 2;
export const BREAKOUT_ROOM_COUNT_MAX = 20;

/** BreakoutPanel 타이머(분) 입력 boundary — 1 ≤ duration ≤ 120. */
export const BREAKOUT_DURATION_MIN_MIN = 1;
export const BREAKOUT_DURATION_MIN_MAX = 120;

/** BreakoutPanel 타이머가 'urgent'(빨강 강조)로 전환되는 잔여 시간 임계 (ms). */
export const BREAKOUT_TIMER_URGENT_THRESHOLD_MS = 60_000;

/**
 * `<input type="number">` value(string)을 정수로 파싱한 뒤 [min, max] 범위로 클램프.
 *
 * - parseInt 결과가 NaN(빈 문자열, 비-숫자 입력) → `min`으로 폴백.
 * - 음수/소수 → `Math.floor` 후 클램프.
 *
 * Why: BreakoutPanel `<input type="number">` onChange가 빈 문자열·문자가 들어오면 NaN으로
 * setState되어 다음 렌더에서 controlled→uncontrolled 경고가 났다. parseInt 결과를 NaN-safe로
 * 폴백 처리하는 단일 source.
 */
export function clampNumberInputToRange(raw: string, min: number, max: number): number {
  const parsed = parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return min;
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

/** BreakoutPanel 타이머 표시용 — 잔여 ms → 분/초/포맷 문자열/긴급 여부. */
export interface BreakoutTimerDisplay {
  mins: number;
  secs: number;
  /** `m:ss` 포맷 (초는 항상 두 자리). 음수 입력은 0으로 클램프. */
  label: string;
  /** 잔여 시간이 60초 미만이면 true (UI에서 빨강 강조). */
  isUrgent: boolean;
}

/**
 * BreakoutPanel 타이머 — 잔여 ms를 사람 읽기 좋은 `m:ss` + urgent flag로 변환.
 *
 * - 음수/NaN → 0으로 클램프 (타이머 종료 후 음수 표시 방지).
 * - 초는 `padStart(2, '0')`으로 항상 두 자리 (1:05, 0:09 형태).
 *
 * Why: TimerBar 인라인은 매 초 `Math.floor(remaining / 60000)` + `padStart` + 임계 비교를
 * 세 번 평가했고, 임계값(60_000ms)이 매직 넘버라 다른 위치에서 다른 값을 쓰면 회귀가 발생했다.
 * 단일 helper로 모아 boundary(0, 정확히 60000ms, 음수 입력)를 회귀로 고정.
 */
export function formatBreakoutTimerDisplay(
  remainingMs: number,
  urgentThresholdMs: number = BREAKOUT_TIMER_URGENT_THRESHOLD_MS,
): BreakoutTimerDisplay {
  const safeRemaining = Number.isFinite(remainingMs) ? Math.max(0, remainingMs) : 0;
  const mins = Math.floor(safeRemaining / 60_000);
  const secs = Math.floor((safeRemaining % 60_000) / 1000);
  return {
    mins,
    secs,
    label: `${mins}:${secs.toString().padStart(2, '0')}`,
    isUrgent: safeRemaining < urgentThresholdMs,
  };
}

/**
 * 한 룸의 참가자 중 `helpRequests`에 등록된 사용자가 있는지 — 첫 번째 매치한 userId를 반환.
 *
 * 매치 없으면 `undefined`. `helpRequests`가 빈 배열이거나 룸 참가자가 0명이어도 안전.
 *
 * Why: BreakoutPanel는 (1) 도움 요청 배지 노출 여부(`some`)와 (2) 클릭 시 onClearHelp에 넘길
 * uid(`find`) 두 가지를 같은 조건으로 두 번 계산했다. 동일 로직 두 번이라 한쪽만 수정되면
 * "배지는 떠 있는데 onClearHelp가 다른 uid를 받아 사라지지 않는" 회귀가 가능. 단일 source로 합친다.
 */
export function findHelpRequesterInRoom(
  roomParticipants: readonly string[],
  helpRequests: readonly string[],
): string | undefined {
  if (helpRequests.length === 0 || roomParticipants.length === 0) return undefined;
  const set = new Set(roomParticipants);
  return helpRequests.find((uid) => set.has(uid));
}

export interface DefaultMemberInfo {
  userId: string;
  name: string;
  role: string;
}

/**
 * 멤버 정보 폴백 — fetch 미완료/없는 참가자에 대해 popup이 표시할 최소 정보.
 *
 * `name`이 빈 문자열이면 identity로 폴백 (popup 헤더가 빈 줄로 보이는 것 방지).
 * `role`은 권한 escalation을 막기 위해 항상 `STUDENT`로 보수적으로 시작.
 */
export function getDefaultMemberInfo(participant: { identity: string; name?: string }): DefaultMemberInfo {
  return {
    userId: participant.identity,
    name: participant.name && participant.name.length > 0 ? participant.name : participant.identity,
    role: DEFAULT_PARTICIPANT_ROLE,
  };
}

/** Reactions LiveKit data channel topic name (sender·receiver must agree). */
export const REACTION_TOPIC = 'reaction';

/** 본인이 보낸 리액션을 ReactionLayer로 전달하는 window CustomEvent name. */
export const REACTION_EVENT = 'campfire:reaction';

/** 한 reaction toast가 화면에 떠 있는 시간(ms). */
export const REACTION_DISPLAY_MS = 3500;

/** 허용된 emoji whitelist — picker UI 노출과 수신 검증 단일 source. */
export const REACTION_EMOJIS = ['👍', '👏', '❤️', '😂', '🎉', '✋'] as const;

/** REACTION_EMOJIS 원소 union type. */
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

/** 송신·수신 메시지 페이로드 — 단일 emoji string. */
export interface ReactionMessage {
  emoji: string;
}

/** 익명 sender fallback — DataChannel에서 from 정보가 비었을 때(테스트/legacy SFU 경유). */
export const REACTION_ANONYMOUS_SENDER_NAME = '익명';

/** 본인이 보낸 리액션의 sender name fallback — name·identity 모두 없을 때(가입 직후 등). */
export const REACTION_LOCAL_SENDER_FALLBACK = '나';

/**
 * emoji가 화이트리스트 통과 여부 (type predicate).
 *
 * Why: 수신측에서 임의 string이 들어오면 ReactionLayer가 알 수 없는 글자로 떠버려
 * 보안/UX 관점에서 모두 위험. 단일 source로 묶어 picker(전송측)와 onMessage(수신측)에서
 * 동일한 화이트리스트를 적용한다.
 */
export function isAllowedReactionEmoji(emoji: string): emoji is ReactionEmoji {
  return (REACTION_EMOJIS as readonly string[]).includes(emoji);
}

/**
 * DataChannel msg.from → 화면에 표시할 sender 이름.
 *
 * - `name` 우선, 비면 `identity`, 둘 다 없으면 fallback (`익명`).
 *
 * Why: LiveKit `RemoteParticipant.name`은 발급 시 누락되면 빈 문자열일 수 있고,
 * identity까지 비어 있는 케이스가 일부 SFU 버전에서 보고됐다. 폴백 체인을 단일 source로 모아
 * '빈 이름 toast' 회귀를 막는다.
 */
export function getReactionSenderName(
  from: { identity?: string; name?: string } | undefined,
  fallback: string = REACTION_ANONYMOUS_SENDER_NAME,
): string {
  if (from?.name && from.name.length > 0) return from.name;
  if (from?.identity && from.identity.length > 0) return from.identity;
  return fallback;
}

/**
 * Uint8Array payload → emoji string. 화이트리스트 미통과·JSON 파싱 실패 시 null.
 *
 * Why: 수신측에서 try/catch + JSON.parse + 화이트리스트 검증을 한 번에 캡슐화한다.
 * try/catch 누락으로 한 번 잘못된 페이로드가 들어오면 ReactionLayer가 throw해서 panel 전체가
 * 죽던 회귀가 있었다. helper로 모아 boundary(빈 배열, 깨진 UTF-8, 다른 shape JSON, 화이트리스트
 * 미통과)를 회귀로 잠근다.
 */
export function decodeReactionPayload(payload: Uint8Array): ReactionEmoji | null {
  try {
    const text = new TextDecoder().decode(payload);
    const parsed = JSON.parse(text) as Partial<ReactionMessage>;
    if (typeof parsed.emoji !== 'string') return null;
    return isAllowedReactionEmoji(parsed.emoji) ? parsed.emoji : null;
  } catch {
    return null;
  }
}

/**
 * emoji → 송신 Uint8Array payload (`{"emoji":"..."}` JSON UTF-8).
 *
 * Why: encode/decode 페어를 한 모듈에 두면 wire format이 분기마다 다르게 진화하는 회귀를
 * 막는다 — JSON.stringify({ emoji })로 단일화.
 */
export function encodeReactionPayload(emoji: ReactionEmoji): Uint8Array {
  return new TextEncoder().encode(JSON.stringify({ emoji } satisfies ReactionMessage));
}

/**
 * ReactionLayer가 toast를 식별할 unique id — `${nowMs}-${counter}` 형태.
 *
 * counter 인자는 호출 측 ref로부터 매번 +1된 값을 받아 동일 ms 안에 여러 reaction이 와도
 * 충돌하지 않게 한다.
 *
 * Why: 동일 ms에 두 reaction이 도착하면 Date.now()만으로는 React key가 겹쳐 "보이지 않는 toast"
 * 회귀가 생긴다(같은 key를 두 번째 항목이 덮어씀). counter를 합쳐 충돌을 봉쇄.
 */
export function nextReactionId(counter: number, now: number = Date.now()): string {
  return `${now}-${counter}`;
}

/**
 * viewer 배너("다른 디바이스에서 카메라 사용 중" + 전환 버튼) 노출 여부.
 *
 * Why: lectureMode prop(서버 토큰 결정값)만 보면, takeover로 publisher 재연결됐는데 prop이
 * 'viewer'로 stale 남을 때 "내 카메라가 송출 중인데 viewer 배너가 뜨는" 불일치가 생긴다.
 * → LiveKit 실제 publish 권한(canPublish)이 true면 배너를 숨겨 현실과 일치시킨다.
 */
export function shouldShowViewerBanner(
  lectureMode: 'publisher' | 'viewer',
  canPublish: boolean | undefined,
): boolean {
  return lectureMode === 'viewer' && canPublish !== true;
}

/**
 * 강의 채팅 도크 렌더 결정 — 'none'(렌더 안 함) | 'placeholder'(로딩) | 'panel'(ChatPanel 마운트).
 *
 * Why: 도크는 continuity(닫았다 열어도 스크롤·소켓 보존)를 위해 닫을 때 언마운트하지 않고
 * `hidden`(display:none) 클래스로만 가린다. 그런데 ChatPanel을 `open=false`(=display:none)일 때
 * 미리 마운트하면, MessageList의 1회성 초기 하단 스크롤이 scrollHeight=0에 대해 no-op이 되고
 * isInitialScrollDone이 영구 true로 박혀 → 나중에 열면 스크롤이 맨 위에 고착된다.
 * → ChatPanel은 "한 번이라도 열린 뒤(hasOpened)"에만 마운트해 첫 마운트가 항상 visible 상태에서
 *   일어나게 한다. hasOpened는 sticky라 이후 닫아도 마운트가 유지돼 continuity는 보존된다.
 */
export function resolveLectureDockRender(
  open: boolean,
  hasOpened: boolean,
  hasChannel: boolean,
): 'none' | 'placeholder' | 'panel' {
  if (!open && !hasOpened) return 'none';
  return hasOpened && hasChannel ? 'panel' : 'placeholder';
}
