import { describe, expect, it } from 'vitest';
import {
  shouldShowViewerBanner,
  resolveLectureDockRender,
  BREAKOUT_DURATION_MIN_MAX,
  BREAKOUT_DURATION_MIN_MIN,
  BREAKOUT_ROOM_COUNT_MAX,
  BREAKOUT_ROOM_COUNT_MIN,
  BREAKOUT_TIMER_URGENT_THRESHOLD_MS,
  clampNumberInputToRange,
  clampPipPosition,
  decodeReactionPayload,
  DEFAULT_PARTICIPANT_ROLE,
  encodeReactionPayload,
  exceedsDragThreshold,
  findHelpRequesterInRoom,
  formatBreakoutTimerDisplay,
  getConnectionBannerInfo,
  getDefaultMemberInfo,
  getGridPageMetrics,
  getMediaPermissionMessageFromError,
  getMediaPermissionMessageFromFailure,
  getParticipantPopupPosition,
  getPipDefaultPosition,
  getReactionSenderName,
  handRaisedAt,
  isAllowedReactionEmoji,
  isHandRaised,
  isPinnedTrackMatch,
  isVisibleScreenShareTrack,
  mapMembersByUserId,
  nextReactionId,
  PARTICIPANT_POPUP_GAP_PX,
  PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX,
  PARTICIPANT_POPUP_WIDTH_PX,
  PIP_DRAG_THRESHOLD,
  PIP_VIEWPORT_MARGIN,
  PIP_MIN_WIDTH,
  clampPipWidth,
  pipDefaultWidth,
  REACTION_ANONYMOUS_SENDER_NAME,
  REACTION_DISPLAY_MS,
  REACTION_EMOJIS,
  REACTION_EVENT,
  REACTION_LOCAL_SENDER_FALLBACK,
  REACTION_TOPIC,
  sortParticipantsForPanel,
  VIDEO_SCREEN_SHARE_SOURCE,
  resolveSttMicTrack,
  sttScreenParticipantId,
  STT_SCREEN_PARTICIPANT_SUFFIX,
  type PanelParticipant,
} from './_lib';

describe('isHandRaised', () => {
  it('undefined / 빈 문자열 / "false" → 손 안 든 상태', () => {
    expect(isHandRaised(undefined)).toBe(false);
    expect(isHandRaised('')).toBe(false);
    expect(isHandRaised('false')).toBe(false);
  });

  it('"true" 리터럴은 손 든 상태로 인정', () => {
    expect(isHandRaised('true')).toBe(true);
  });

  it('timestamp string 같은 임의의 truthy string은 손 든 상태', () => {
    expect(isHandRaised('1716000000000')).toBe(true);
    expect(isHandRaised('0')).toBe(true); // string '0'도 truthy
  });

  it('"False"/"FALSE" 등 대소문자 다른 값은 명시적으로 false 아님 (case-sensitive)', () => {
    // attribute는 client가 보낸 그대로라 'False' literal이 들어오면 손 든 상태로 본다
    // — 클라이언트 표준은 lowercase 'false'이고, 그 외는 broken client → 보수적으로 hand up.
    expect(isHandRaised('False')).toBe(true);
    expect(isHandRaised('FALSE')).toBe(true);
  });
});

describe('handRaisedAt', () => {
  it('손 안 든 상태는 +Infinity (정렬 시 가장 뒤)', () => {
    expect(handRaisedAt(undefined)).toBe(Number.POSITIVE_INFINITY);
    expect(handRaisedAt('')).toBe(Number.POSITIVE_INFINITY);
    expect(handRaisedAt('false')).toBe(Number.POSITIVE_INFINITY);
  });

  it('정상 timestamp는 그대로 반환', () => {
    expect(handRaisedAt('1716000000000')).toBe(1716000000000);
    expect(handRaisedAt('0')).toBe(0);
  });

  it('"true" 같은 비-숫자 truthy 문자열은 0 (legacy client safeguard — 가장 먼저 처리)', () => {
    expect(handRaisedAt('true')).toBe(0);
    expect(handRaisedAt('handraised')).toBe(0);
  });

  it('정렬 시 손 든 사람 → 손 안 든 사람 순 + 손 든 사람 내에서는 오래된 순', () => {
    const values: (string | undefined)[] = ['1000', undefined, '2000', '0', undefined, 'true'];
    const sorted = [...values].sort((a, b) => handRaisedAt(a) - handRaisedAt(b));
    // 'true'(=0)와 '0'(=0)이 가장 앞, 그 다음 1000, 2000, 마지막 두 undefined
    expect(sorted.slice(0, 2).every((v) => handRaisedAt(v) === 0)).toBe(true);
    expect(sorted[2]).toBe('1000');
    expect(sorted[3]).toBe('2000');
    expect(sorted.slice(4).every((v) => v === undefined)).toBe(true);
  });
});

describe('clampPipPosition', () => {
  const viewport = { width: 1920, height: 1080 };

  it('viewport 안 좌표는 그대로', () => {
    expect(clampPipPosition({ x: 500, y: 300 }, 320, 180, viewport)).toEqual({ x: 500, y: 300 });
  });

  it('우측/하단 경계를 넘으면 viewport - element - margin으로 보정', () => {
    expect(clampPipPosition({ x: 5000, y: 5000 }, 320, 180, viewport)).toEqual({
      x: 1920 - 320 - PIP_VIEWPORT_MARGIN,
      y: 1080 - 180 - PIP_VIEWPORT_MARGIN,
    });
  });

  it('좌측/상단 경계를 넘으면 margin으로 보정 (음수 좌표 방지)', () => {
    expect(clampPipPosition({ x: -100, y: -50 }, 320, 180, viewport)).toEqual({
      x: PIP_VIEWPORT_MARGIN,
      y: PIP_VIEWPORT_MARGIN,
    });
  });

  it('element가 viewport보다 크면 좌상단을 margin에 고정 (Math.max가 우선)', () => {
    // narrow viewport 200x150에 PiP 320x180이 들어가야 할 때
    // — Math.min(200-320-8, 50)=-128, Math.max(8, -128)=8
    expect(clampPipPosition({ x: 50, y: 30 }, 320, 180, { width: 200, height: 150 })).toEqual({
      x: PIP_VIEWPORT_MARGIN,
      y: PIP_VIEWPORT_MARGIN,
    });
  });

  it('custom margin override', () => {
    expect(clampPipPosition({ x: -100, y: -100 }, 320, 180, viewport, 32)).toEqual({ x: 32, y: 32 });
  });

  it('정확히 boundary 값(viewport - element - margin)은 그대로 통과', () => {
    const x = 1920 - 320 - PIP_VIEWPORT_MARGIN;
    const y = 1080 - 180 - PIP_VIEWPORT_MARGIN;
    expect(clampPipPosition({ x, y }, 320, 180, viewport)).toEqual({ x, y });
  });
});

describe('clampPipWidth', () => {
  const wide = { width: 1920, height: 1080 };

  it('범위 안 값은 그대로(반올림)', () => {
    expect(clampPipWidth(480, wide)).toBe(480);
  });

  it('기본 MIN 미만은 MIN으로', () => {
    expect(clampPipWidth(100, wide)).toBe(PIP_MIN_WIDTH);
  });

  it('명시 min 전달 시 그 값을 하한으로', () => {
    // 자유 리사이즈는 현재 기본폭(320)을 하한으로 전달
    expect(clampPipWidth(100, wide, 320)).toBe(320);
    expect(clampPipWidth(500, wide, 320)).toBe(500);
  });

  it('viewport*0.9 초과는 그 값으로 cap', () => {
    // 360px 폰: max = 360*0.9 = 324
    expect(clampPipWidth(640, { width: 360, height: 800 }, 192)).toBe(324);
  });

  it('초저해상도에서도 min은 보장(min이 max보다 클 때 min 우선)', () => {
    // width 200 → 0.9*200=180 < min(240) → min 우선
    expect(clampPipWidth(640, { width: 200, height: 400 })).toBe(PIP_MIN_WIDTH);
  });
});

describe('pipDefaultWidth', () => {
  it('모바일(<640)은 192', () => {
    expect(pipDefaultWidth({ width: 390, height: 800 })).toBe(192);
  });
  it('데스크탑(>=640)은 320', () => {
    expect(pipDefaultWidth({ width: 1280, height: 800 })).toBe(320);
  });
});

describe('getPipDefaultPosition', () => {
  it('우측 하단 corner — viewport - element - 16px', () => {
    expect(getPipDefaultPosition(320, 180, { width: 1920, height: 1080 })).toEqual({
      x: 1920 - 320 - 16,
      y: 1080 - 180 - 16,
    });
  });

  it('custom margin override', () => {
    expect(getPipDefaultPosition(320, 180, { width: 1920, height: 1080 }, 32)).toEqual({
      x: 1920 - 320 - 32,
      y: 1080 - 180 - 32,
    });
  });

  it('모바일(<640): 우상단 — y는 상단 오프셋(하단 입력창 회피), x는 음수 가능(clamp가 처리)', () => {
    // 좁은 viewport(<640)는 모바일로 간주 → y는 상단 고정(PIP_MOBILE_TOP_OFFSET), x는 corner(음수면 clamp).
    expect(getPipDefaultPosition(320, 180, { width: 200, height: 150 })).toEqual({
      x: 200 - 320 - 16,
      y: 64,
    });
  });

  it('모바일 일반 viewport(390): 우상단', () => {
    expect(getPipDefaultPosition(192, 108, { width: 390, height: 844 })).toEqual({
      x: 390 - 192 - 16,
      y: 64,
    });
  });
});

describe('exceedsDragThreshold', () => {
  it('두 축 모두 임계 미만이면 false (= 클릭으로 처리)', () => {
    expect(exceedsDragThreshold(0, 0)).toBe(false);
    expect(exceedsDragThreshold(3, 3)).toBe(false);
    expect(exceedsDragThreshold(-3, -3)).toBe(false);
  });

  it('한 축이라도 임계 이상이면 true (= 드래그)', () => {
    expect(exceedsDragThreshold(4, 0)).toBe(true);
    expect(exceedsDragThreshold(0, 4)).toBe(true);
    expect(exceedsDragThreshold(-5, 1)).toBe(true);
    expect(exceedsDragThreshold(1, -5)).toBe(true);
  });

  it('정확히 임계값(=4)은 드래그로 분류 (>=)', () => {
    expect(exceedsDragThreshold(PIP_DRAG_THRESHOLD, 0)).toBe(true);
    expect(exceedsDragThreshold(0, PIP_DRAG_THRESHOLD)).toBe(true);
  });

  it('custom threshold override', () => {
    expect(exceedsDragThreshold(5, 0, 10)).toBe(false);
    expect(exceedsDragThreshold(10, 0, 10)).toBe(true);
  });
});

describe('isVisibleScreenShareTrack', () => {
  const screenShareSource = VIDEO_SCREEN_SHARE_SOURCE;

  it('스크린 공유 아닌 트랙(camera 등)은 항상 false', () => {
    expect(
      isVisibleScreenShareTrack({
        source: 'camera',
        publication: { isSubscribed: true },
        participant: { isLocal: false },
      }),
    ).toBe(false);
  });

  it('publication이 없으면 false (placeholder 트랙 보호)', () => {
    expect(
      isVisibleScreenShareTrack({
        source: screenShareSource,
        publication: undefined,
        participant: { isLocal: true },
      }),
    ).toBe(false);
  });

  it('local publish는 isSubscribed=undefined여도 true (LocalTrackPublication 시맨틱)', () => {
    expect(
      isVisibleScreenShareTrack({
        source: screenShareSource,
        publication: {},
        participant: { isLocal: true },
      }),
    ).toBe(true);
  });

  it('원격 트랙은 isSubscribed === true 일 때만 true', () => {
    const base = {
      source: screenShareSource,
      participant: { isLocal: false },
    };
    expect(isVisibleScreenShareTrack({ ...base, publication: { isSubscribed: true } })).toBe(true);
    expect(isVisibleScreenShareTrack({ ...base, publication: { isSubscribed: false } })).toBe(false);
    // race window: undefined여도 false (인라인 코드의 `=== true` 비교 의도 보존)
    expect(isVisibleScreenShareTrack({ ...base, publication: {} })).toBe(false);
  });

  it('custom screenShareSource override (테스트 용 별도 값)', () => {
    expect(
      isVisibleScreenShareTrack(
        {
          source: 'my-share',
          publication: { isSubscribed: true },
          participant: { isLocal: false },
        },
        'my-share',
      ),
    ).toBe(true);
  });
});

describe('isPinnedTrackMatch', () => {
  it('pinned이 null이면 항상 false', () => {
    expect(isPinnedTrackMatch(null, { identity: 'a', source: 'camera' })).toBe(false);
  });

  it('candidate가 undefined여도 false (안전 기본)', () => {
    expect(isPinnedTrackMatch({ identity: 'a', source: 'camera' }, undefined)).toBe(false);
  });

  it('identity 같지만 source 다르면 false (한 사람 카메라/스크린 동시 publish 구분)', () => {
    expect(
      isPinnedTrackMatch({ identity: 'a', source: 'camera' }, { identity: 'a', source: 'screen_share' }),
    ).toBe(false);
  });

  it('source 같지만 identity 다르면 false', () => {
    expect(isPinnedTrackMatch({ identity: 'a', source: 'camera' }, { identity: 'b', source: 'camera' })).toBe(false);
  });

  it('identity + source 둘 다 일치하면 true', () => {
    expect(
      isPinnedTrackMatch({ identity: 'a', source: 'screen_share' }, { identity: 'a', source: 'screen_share' }),
    ).toBe(true);
  });
});

describe('getGridPageMetrics', () => {
  it('빈 목록(0개)은 totalPages 0, slice 윈도우도 0..0', () => {
    expect(getGridPageMetrics(0, 25, 0)).toEqual({ totalPages: 0, safePage: 0, start: 0, end: 0 });
  });

  it('정확히 한 페이지(<=ITEMS_PER_PAGE)는 totalPages 1, end = totalCount', () => {
    expect(getGridPageMetrics(7, 25, 0)).toEqual({ totalPages: 1, safePage: 0, start: 0, end: 7 });
    expect(getGridPageMetrics(25, 25, 0)).toEqual({ totalPages: 1, safePage: 0, start: 0, end: 25 });
  });

  it('정확한 배수는 마지막 페이지가 가득 찬 형태', () => {
    expect(getGridPageMetrics(50, 25, 1)).toEqual({ totalPages: 2, safePage: 1, start: 25, end: 50 });
  });

  it('마지막 페이지가 부분 가득(remainder)인 케이스 — end는 totalCount로 클램프', () => {
    expect(getGridPageMetrics(27, 25, 1)).toEqual({ totalPages: 2, safePage: 1, start: 25, end: 27 });
  });

  it('requestedPage가 totalPages 초과면 safePage = totalPages - 1 로 클램프', () => {
    expect(getGridPageMetrics(50, 25, 99)).toEqual({ totalPages: 2, safePage: 1, start: 25, end: 50 });
  });

  it('requestedPage 음수는 safePage = 0', () => {
    expect(getGridPageMetrics(50, 25, -3)).toEqual({ totalPages: 2, safePage: 0, start: 0, end: 25 });
  });

  it('itemsPerPage <= 0은 totalPages 0, slice 윈도우 0..0 (방어적)', () => {
    expect(getGridPageMetrics(50, 0, 0)).toEqual({ totalPages: 0, safePage: 0, start: 0, end: 0 });
    expect(getGridPageMetrics(50, -5, 0)).toEqual({ totalPages: 0, safePage: 0, start: 0, end: 0 });
  });

  it('birdsEye(7×7) 페이지 — 49개씩 + 100개 → 3페이지', () => {
    expect(getGridPageMetrics(100, 49, 2)).toEqual({ totalPages: 3, safePage: 2, start: 98, end: 100 });
  });

  it('totalCount가 소수면 floor (실수 입력 방어)', () => {
    expect(getGridPageMetrics(7.7, 25, 0)).toEqual({ totalPages: 1, safePage: 0, start: 0, end: 7 });
  });
});

describe('getConnectionBannerInfo', () => {
  it('connected는 null (배너 미표시)', () => {
    expect(getConnectionBannerInfo('connected')).toBeNull();
  });

  it('connecting은 정보 톤 안내', () => {
    expect(getConnectionBannerInfo('connecting')).toEqual({ message: '연결 중…', isError: false });
  });

  it('reconnecting / signalReconnecting은 같은 자동 재연결 안내', () => {
    expect(getConnectionBannerInfo('reconnecting')).toEqual({
      message: '연결이 끊겼습니다. 자동 재연결 중…',
      isError: false,
    });
    expect(getConnectionBannerInfo('signalReconnecting')).toEqual({
      message: '연결이 끊겼습니다. 자동 재연결 중…',
      isError: false,
    });
  });

  it('disconnected는 회복 불가 톤(isError=true) — 새로고침 안내', () => {
    expect(getConnectionBannerInfo('disconnected')).toEqual({
      message: '연결이 끊겼습니다. 페이지를 새로고침해주세요.',
      isError: true,
    });
  });

  it('알 수 없는 값은 보수적 fallback (배너는 노출하되 정보 톤)', () => {
    expect(getConnectionBannerInfo('nope')).toEqual({ message: '연결 상태 확인 중…', isError: false });
    expect(getConnectionBannerInfo('')).toEqual({ message: '연결 상태 확인 중…', isError: false });
  });
});

describe('getMediaPermissionMessageFromError', () => {
  it('NotAllowedError(name) → 권한 거부 안내', () => {
    expect(getMediaPermissionMessageFromError({ name: 'NotAllowedError', message: '' })).toBe(
      '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.',
    );
  });

  it('메시지에 permission/denied/allow 포함도 권한 거부 안내 (대소문자 무관)', () => {
    expect(getMediaPermissionMessageFromError({ name: 'OtherError', message: 'Permission denied' })).toBe(
      '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.',
    );
    expect(getMediaPermissionMessageFromError({ name: '', message: 'please ALLOW camera' })).toBe(
      '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.',
    );
  });

  it('NotFoundError(name) 또는 메시지 패턴 → 장치 미발견 안내', () => {
    expect(getMediaPermissionMessageFromError({ name: 'NotFoundError', message: '' })).toBe(
      '카메라·마이크 장치를 찾을 수 없습니다. 연결 상태를 확인해 주세요.',
    );
    expect(getMediaPermissionMessageFromError({ name: '', message: 'no device available' })).toBe(
      '카메라·마이크 장치를 찾을 수 없습니다. 연결 상태를 확인해 주세요.',
    );
  });

  it('일반 transport/timeout 에러는 null (배너로는 안 띄움 — LiveKit 재연결에 위임)', () => {
    expect(getMediaPermissionMessageFromError({ name: 'TimeoutError', message: 'connection timed out' })).toBeNull();
    expect(getMediaPermissionMessageFromError({})).toBeNull();
  });

  it('NotAllowedError는 메시지가 비어 있어도 권한 안내 (name 우선)', () => {
    expect(getMediaPermissionMessageFromError({ name: 'NotAllowedError' })).toBe(
      '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.',
    );
  });
});

describe('getMediaPermissionMessageFromFailure', () => {
  it('PermissionDenied → 권한 거부 안내', () => {
    expect(getMediaPermissionMessageFromFailure('PermissionDenied')).toBe(
      '브라우저에서 카메라 또는 마이크 권한을 거부했습니다.',
    );
  });

  it('NotFound → 장치 없음 안내', () => {
    expect(getMediaPermissionMessageFromFailure('NotFound')).toBe('카메라·마이크 장치를 찾을 수 없습니다.');
  });

  it('DeviceInUse → 다른 앱 점유 안내', () => {
    expect(getMediaPermissionMessageFromFailure('DeviceInUse')).toBe('다른 앱이 카메라·마이크를 사용 중입니다.');
  });

  it('알 수 없는 / undefined failure는 null', () => {
    expect(getMediaPermissionMessageFromFailure(undefined)).toBeNull();
    expect(getMediaPermissionMessageFromFailure('Unknown')).toBeNull();
    expect(getMediaPermissionMessageFromFailure('')).toBeNull();
  });
});

describe('sortParticipantsForPanel', () => {
  function p(over: Partial<PanelParticipant>): PanelParticipant {
    return { isLocal: false, identity: 'x', name: undefined, attributes: undefined, ...over };
  }

  it('본인은 항상 맨 앞 (이름 가나다와 무관하게)', () => {
    const local = p({ isLocal: true, identity: 'me', name: '나' });
    const other = p({ identity: 'a', name: '가' }); // '가' < '나' 지만 본인이 우선
    const sorted = sortParticipantsForPanel([other, local]);
    expect(sorted[0]).toBe(local);
    expect(sorted[1]).toBe(other);
  });

  it('본인 외에는 손 들었는지와 무관하게 이름 가나다순 (TASK-6204)', () => {
    const a = p({ identity: 'a', name: '나' });
    const b = p({ identity: 'b', name: '가', attributes: { handRaised: '1000' } }); // 손 들어도 우선 아님
    const sorted = sortParticipantsForPanel([a, b]);
    expect(sorted.map((x) => x.name)).toEqual(['가', '나']);
  });

  it('한글 이름 가나다(ko) 정렬', () => {
    const a = p({ identity: 'a', name: '다현' });
    const b = p({ identity: 'b', name: '가영' });
    const c = p({ identity: 'c', name: '나라' });
    const sorted = sortParticipantsForPanel([a, b, c]);
    expect(sorted.map((x) => x.name)).toEqual(['가영', '나라', '다현']);
  });

  it('이름이 비어 있으면 identity로 폴백 정렬', () => {
    const a = p({ identity: 'zoe', name: undefined });
    const b = p({ identity: 'alice', name: undefined });
    const sorted = sortParticipantsForPanel([a, b]);
    expect(sorted.map((x) => x.identity)).toEqual(['alice', 'zoe']);
  });

  it('input 배열을 mutate하지 않음 (참조 무결성)', () => {
    const input = [p({ identity: 'b' }), p({ identity: 'a' })];
    const before = [...input];
    sortParticipantsForPanel(input);
    expect(input).toEqual(before);
  });

  it('빈 배열은 빈 배열', () => {
    expect(sortParticipantsForPanel([])).toEqual([]);
  });
});

describe('getParticipantPopupPosition', () => {
  it('일반 케이스 — popup이 row 왼쪽에 popupWidth + gap 만큼 떨어져 배치', () => {
    expect(getParticipantPopupPosition({ left: 1500, top: 200 })).toEqual({
      x: 1500 - PARTICIPANT_POPUP_WIDTH_PX - PARTICIPANT_POPUP_GAP_PX,
      y: 200,
    });
  });

  it('viewport 좌측을 넘어가면 margin으로 클램프 (음수 좌표 방지)', () => {
    expect(getParticipantPopupPosition({ left: 100, top: 200 })).toEqual({
      x: PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX,
      y: 200,
    });
  });

  it('viewport 상단을 넘어가면 margin으로 클램프 (rect.top 음수 케이스)', () => {
    expect(getParticipantPopupPosition({ left: 1500, top: -50 })).toEqual({
      x: 1500 - PARTICIPANT_POPUP_WIDTH_PX - PARTICIPANT_POPUP_GAP_PX,
      y: PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX,
    });
  });

  it('rect.top 정확히 margin 값은 통과 (boundary)', () => {
    expect(getParticipantPopupPosition({ left: 1500, top: PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX })).toEqual({
      x: 1500 - PARTICIPANT_POPUP_WIDTH_PX - PARTICIPANT_POPUP_GAP_PX,
      y: PARTICIPANT_POPUP_VIEWPORT_MARGIN_PX,
    });
  });

  it('custom popupWidth override (디자인 시스템 변경 대비)', () => {
    expect(getParticipantPopupPosition({ left: 1500, top: 200 }, { popupWidth: 360 })).toEqual({
      x: 1500 - 360 - PARTICIPANT_POPUP_GAP_PX,
      y: 200,
    });
  });

  it('custom margin / gap override', () => {
    expect(
      getParticipantPopupPosition({ left: 100, top: 30 }, { viewportMargin: 16, gap: 12 }),
    ).toEqual({
      x: 16, // 100 - 288 - 12 = -200, clamp to 16
      y: 30,
    });
  });

  it('PARTICIPANT_POPUP_WIDTH_PX는 Tailwind w-72(=18rem * 16) 시각 토큰', () => {
    // 디자인 토큰 회귀 잠금 — w-72 클래스를 다른 값으로 바꾸면 popup이 row와 겹치거나 멀어짐
    expect(PARTICIPANT_POPUP_WIDTH_PX).toBe(288);
  });
});

describe('mapMembersByUserId', () => {
  it('userId를 key로 record를 만든다', () => {
    const map = mapMembersByUserId([
      { userId: 'u1', name: 'Alice' },
      { userId: 'u2', name: 'Bob' },
    ]);
    expect(map['u1']).toEqual({ userId: 'u1', name: 'Alice' });
    expect(map['u2']).toEqual({ userId: 'u2', name: 'Bob' });
  });

  it('빈 배열 → 빈 record', () => {
    expect(mapMembersByUserId([])).toEqual({});
  });

  it('같은 userId가 두 번 들어오면 마지막 항목이 승 (last-write-wins)', () => {
    const map = mapMembersByUserId([
      { userId: 'u1', name: 'old' },
      { userId: 'u1', name: 'new' },
    ]);
    expect(map['u1']).toEqual({ userId: 'u1', name: 'new' });
  });

  it('input 배열 무변형', () => {
    const input = [{ userId: 'u1' }, { userId: 'u2' }];
    const before = [...input];
    mapMembersByUserId(input);
    expect(input).toEqual(before);
  });
});

describe('getDefaultMemberInfo', () => {
  it('participant.name이 있으면 그대로 사용 + role은 STUDENT (보수적 권한)', () => {
    expect(getDefaultMemberInfo({ identity: 'u1', name: 'Alice' })).toEqual({
      userId: 'u1',
      name: 'Alice',
      role: 'STUDENT',
    });
  });

  it('participant.name이 빈 문자열이면 identity로 폴백', () => {
    expect(getDefaultMemberInfo({ identity: 'u1', name: '' })).toEqual({
      userId: 'u1',
      name: 'u1',
      role: 'STUDENT',
    });
  });

  it('participant.name이 undefined여도 identity로 폴백 (popup 헤더 빈 줄 방지)', () => {
    expect(getDefaultMemberInfo({ identity: 'u1' })).toEqual({
      userId: 'u1',
      name: 'u1',
      role: 'STUDENT',
    });
  });

  it('DEFAULT_PARTICIPANT_ROLE은 STUDENT (권한 escalation 방지 회귀 잠금)', () => {
    // 다른 role로 바꾸면 멤버 fetch 미완료 상태에서 popup이 강사/관리자 액션을 보여줄 수 있다.
    expect(DEFAULT_PARTICIPANT_ROLE).toBe('STUDENT');
  });
});

describe('clampNumberInputToRange', () => {
  it('정상 정수는 [min, max] 범위 안이면 그대로 반환', () => {
    expect(clampNumberInputToRange('5', 2, 20)).toBe(5);
    expect(clampNumberInputToRange('15', 1, 120)).toBe(15);
  });

  it('범위 초과는 max로 클램프 (룸 수 25 입력 → 20)', () => {
    expect(clampNumberInputToRange('25', BREAKOUT_ROOM_COUNT_MIN, BREAKOUT_ROOM_COUNT_MAX)).toBe(BREAKOUT_ROOM_COUNT_MAX);
  });

  it('범위 미만은 min으로 클램프 (룸 수 1 입력 → 2)', () => {
    expect(clampNumberInputToRange('1', BREAKOUT_ROOM_COUNT_MIN, BREAKOUT_ROOM_COUNT_MAX)).toBe(BREAKOUT_ROOM_COUNT_MIN);
  });

  it('빈 문자열·비-숫자(NaN parseInt 결과)는 min으로 폴백 (controlled→uncontrolled 회귀 방지)', () => {
    expect(clampNumberInputToRange('', BREAKOUT_DURATION_MIN_MIN, BREAKOUT_DURATION_MIN_MAX)).toBe(BREAKOUT_DURATION_MIN_MIN);
    expect(clampNumberInputToRange('abc', BREAKOUT_DURATION_MIN_MIN, BREAKOUT_DURATION_MIN_MAX)).toBe(BREAKOUT_DURATION_MIN_MIN);
  });

  it('소수 문자열은 floor 후 클램프 ("3.7" → 3)', () => {
    expect(clampNumberInputToRange('3.7', 2, 20)).toBe(3);
  });

  it('음수 문자열은 min으로 클램프', () => {
    expect(clampNumberInputToRange('-5', 1, 120)).toBe(1);
  });
});

describe('formatBreakoutTimerDisplay', () => {
  it('정확히 1분이면 1:00 + non-urgent (임계 초과 — 60_000ms 미만이 urgent)', () => {
    const r = formatBreakoutTimerDisplay(60_000);
    expect(r).toEqual({ mins: 1, secs: 0, label: '1:00', isUrgent: false });
  });

  it('59초 999ms는 0:59 + urgent (임계 직전)', () => {
    const r = formatBreakoutTimerDisplay(59_999);
    expect(r).toEqual({ mins: 0, secs: 59, label: '0:59', isUrgent: true });
  });

  it('초는 항상 두 자리(padStart) — 5초 잔여 → "0:05"', () => {
    const r = formatBreakoutTimerDisplay(5_000);
    expect(r.label).toBe('0:05');
  });

  it('15분 30초 잔여는 15:30, non-urgent', () => {
    const r = formatBreakoutTimerDisplay(15 * 60_000 + 30_000);
    expect(r).toEqual({ mins: 15, secs: 30, label: '15:30', isUrgent: false });
  });

  it('음수 잔여는 0으로 클램프 (타이머 종료 후 음수 표시 방지)', () => {
    expect(formatBreakoutTimerDisplay(-1000)).toEqual({ mins: 0, secs: 0, label: '0:00', isUrgent: true });
  });

  it('NaN 잔여는 0으로 폴백', () => {
    expect(formatBreakoutTimerDisplay(Number.NaN)).toEqual({ mins: 0, secs: 0, label: '0:00', isUrgent: true });
  });

  it('urgent 임계는 인자로 override 가능 (테스트/정책 변경 대응)', () => {
    const r = formatBreakoutTimerDisplay(120_000, 180_000);
    expect(r.isUrgent).toBe(true); // 2분 < 3분 임계
  });

  it('BREAKOUT_TIMER_URGENT_THRESHOLD_MS 상수는 60초 (UI 빨강 강조 회귀 잠금)', () => {
    expect(BREAKOUT_TIMER_URGENT_THRESHOLD_MS).toBe(60_000);
  });
});

describe('findHelpRequesterInRoom', () => {
  it('helpRequests 빈 배열이면 항상 undefined', () => {
    expect(findHelpRequesterInRoom(['u1', 'u2'], [])).toBeUndefined();
  });

  it('roomParticipants 빈 배열이면 항상 undefined', () => {
    expect(findHelpRequesterInRoom([], ['u1'])).toBeUndefined();
  });

  it('교집합 없으면 undefined', () => {
    expect(findHelpRequesterInRoom(['a', 'b'], ['x', 'y'])).toBeUndefined();
  });

  it('첫 번째 매치한 helpRequest uid 반환 (helpRequests 순서 기준)', () => {
    expect(findHelpRequesterInRoom(['a', 'b', 'c'], ['x', 'b', 'a'])).toBe('b');
  });

  it('동일 uid가 여러 번 들어와도 정상 매치 (Set으로 정규화)', () => {
    expect(findHelpRequesterInRoom(['a', 'a', 'b'], ['b'])).toBe('b');
  });

  it('대규모 룸에서도 정확 — Set lookup이라 O(n+m)', () => {
    const room = Array.from({ length: 100 }, (_, i) => `u${i}`);
    expect(findHelpRequesterInRoom(room, ['ux', 'u50'])).toBe('u50');
  });
});

describe('REACTION_* constants', () => {
  it('topic / event / display ms 상수 잠금 — sender·receiver 약속', () => {
    expect(REACTION_TOPIC).toBe('reaction');
    expect(REACTION_EVENT).toBe('campfire:reaction');
    expect(REACTION_DISPLAY_MS).toBe(3500);
  });

  it('emoji whitelist는 6개 picker 노출 emoji와 일치', () => {
    expect(REACTION_EMOJIS).toEqual(['👍', '👏', '❤️', '😂', '🎉', '✋']);
  });

  it('익명 / 본인 fallback 이름 잠금', () => {
    expect(REACTION_ANONYMOUS_SENDER_NAME).toBe('익명');
    expect(REACTION_LOCAL_SENDER_FALLBACK).toBe('나');
  });
});

describe('isAllowedReactionEmoji', () => {
  it('whitelist 통과', () => {
    expect(isAllowedReactionEmoji('👍')).toBe(true);
    expect(isAllowedReactionEmoji('✋')).toBe(true);
  });

  it('whitelist 외 emoji는 거부 (수신측 보안 가드)', () => {
    expect(isAllowedReactionEmoji('💩')).toBe(false);
    expect(isAllowedReactionEmoji('🔥')).toBe(false);
  });

  it('빈 문자열·임의 string도 거부', () => {
    expect(isAllowedReactionEmoji('')).toBe(false);
    expect(isAllowedReactionEmoji('not-an-emoji')).toBe(false);
  });
});

describe('getReactionSenderName', () => {
  it('name 우선 — 비지 않은 name 반환', () => {
    expect(getReactionSenderName({ name: '재헌', identity: 'user-1' })).toBe('재헌');
  });

  it('name이 빈 문자열이면 identity 폴백', () => {
    expect(getReactionSenderName({ name: '', identity: 'user-2' })).toBe('user-2');
  });

  it('name·identity 모두 비면 기본 fallback (익명)', () => {
    expect(getReactionSenderName({ name: '', identity: '' })).toBe('익명');
    expect(getReactionSenderName(undefined)).toBe('익명');
  });

  it('fallback 인자로 본인용 "나" 같은 다른 값 override 가능', () => {
    expect(getReactionSenderName({}, '나')).toBe('나');
    expect(getReactionSenderName(undefined, '나')).toBe('나');
  });
});

describe('decodeReactionPayload', () => {
  function bytes(s: string): Uint8Array {
    return new TextEncoder().encode(s);
  }

  it('정상 페이로드 → emoji 반환', () => {
    expect(decodeReactionPayload(bytes('{"emoji":"👍"}'))).toBe('👍');
  });

  it('whitelist 미통과 emoji → null (보안 가드)', () => {
    expect(decodeReactionPayload(bytes('{"emoji":"💩"}'))).toBeNull();
  });

  it('JSON 파싱 실패 → null (panel crash 방지)', () => {
    expect(decodeReactionPayload(bytes('not-json'))).toBeNull();
    expect(decodeReactionPayload(bytes(''))).toBeNull();
  });

  it('emoji 필드 누락/비-string → null', () => {
    expect(decodeReactionPayload(bytes('{}'))).toBeNull();
    expect(decodeReactionPayload(bytes('{"emoji":42}'))).toBeNull();
    expect(decodeReactionPayload(bytes('{"foo":"bar"}'))).toBeNull();
  });

  it('인코드→디코드 round-trip 보존', () => {
    for (const e of REACTION_EMOJIS) {
      expect(decodeReactionPayload(encodeReactionPayload(e))).toBe(e);
    }
  });
});

describe('encodeReactionPayload', () => {
  it('JSON shape `{"emoji":"..."}` UTF-8 bytes 반환', () => {
    const bytes = encodeReactionPayload('🎉');
    const text = new TextDecoder().decode(bytes);
    expect(JSON.parse(text)).toEqual({ emoji: '🎉' });
  });
});

describe('nextReactionId', () => {
  it('동일 ms·다른 counter면 id 충돌 없음', () => {
    expect(nextReactionId(1, 1000)).toBe('1000-1');
    expect(nextReactionId(2, 1000)).toBe('1000-2');
    expect(nextReactionId(1, 1000)).not.toBe(nextReactionId(2, 1000));
  });

  it('now 기본값은 Date.now() — 호출 시점이 다르면 prefix가 달라진다', () => {
    const a = nextReactionId(1);
    const b = nextReactionId(1, Date.now() + 1);
    expect(a).not.toBe(b);
  });
});

describe('resolveSttMicTrack', () => {
  // MediaStreamTrack 대신 구조적으로 호환되는 더미 객체 사용 (node 환경 DOM 미존재).
  const fakeTrack = { id: 'mic-1' } as unknown as MediaStreamTrack;

  it('마이크 ON + 트랙 존재 → 트랙 반환 (연결)', () => {
    expect(resolveSttMicTrack({ micEnabled: true, track: fakeTrack })).toBe(fakeTrack);
  });

  it('마이크 OFF(mute) → null (트랙이 있어도 미연결 — 핵심 게이트)', () => {
    expect(resolveSttMicTrack({ micEnabled: false, track: fakeTrack })).toBeNull();
  });

  it('마이크 ON이지만 트랙 미발행(입장 직후) → null', () => {
    expect(resolveSttMicTrack({ micEnabled: true, track: null })).toBeNull();
    expect(resolveSttMicTrack({ micEnabled: true, track: undefined })).toBeNull();
  });
});

describe('sttScreenParticipantId', () => {
  it('identity에 __screen suffix를 붙여 별도 화자로 구분', () => {
    expect(sttScreenParticipantId('usr-1')).toBe(`usr-1${STT_SCREEN_PARTICIPANT_SUFFIX}`);
    expect(sttScreenParticipantId('usr-1')).toBe('usr-1__screen');
  });

  it('마이크 participant_id(원본 identity)와 절대 겹치지 않는다', () => {
    const identity = 'usr-1';
    expect(sttScreenParticipantId(identity)).not.toBe(identity);
  });
});

describe('shouldShowViewerBanner', () => {
  it('viewer + canPublish=false → 배너 표시(정상 viewer)', () => {
    expect(shouldShowViewerBanner('viewer', false)).toBe(true);
  });
  it('viewer + canPublish=undefined(연결 중) → 표시', () => {
    expect(shouldShowViewerBanner('viewer', undefined)).toBe(true);
  });
  it('viewer prop이 stale이어도 실제 canPublish=true면 숨김(버그 수정 핵심)', () => {
    expect(shouldShowViewerBanner('viewer', true)).toBe(false);
  });
  it('publisher면 항상 숨김', () => {
    expect(shouldShowViewerBanner('publisher', false)).toBe(false);
    expect(shouldShowViewerBanner('publisher', true)).toBe(false);
  });
});

describe('resolveLectureDockRender — 강의 채팅 도크 마운트 게이트', () => {
  it('한 번도 안 열렸고 닫힘 → none (렌더 안 함)', () => {
    expect(resolveLectureDockRender(false, false, false)).toBe('none');
    // 닫혀 있으면 channelId가 있어도 ChatPanel을 미리 마운트하지 않는다(display:none 마운트 방지).
    expect(resolveLectureDockRender(false, false, true)).toBe('none');
  });

  it('열렸지만 hasOpened 아직 false(open 전환 첫 프레임) → placeholder', () => {
    // open=true가 된 첫 커밋: 효과로 hasOpened가 true 되기 전이라 placeholder, 다음 커밋에 panel.
    expect(resolveLectureDockRender(true, false, true)).toBe('placeholder');
  });

  it('한 번 열린 뒤 channelId 있으면 → panel (이후 닫혀도 마운트 유지=continuity)', () => {
    expect(resolveLectureDockRender(true, true, true)).toBe('panel');
    expect(resolveLectureDockRender(false, true, true)).toBe('panel');
  });

  it('한 번 열렸으나 channelId 아직 없음 → placeholder', () => {
    expect(resolveLectureDockRender(true, true, false)).toBe('placeholder');
    expect(resolveLectureDockRender(false, true, false)).toBe('placeholder');
  });
});
