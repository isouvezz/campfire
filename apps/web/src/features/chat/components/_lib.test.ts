import type { MessageDto } from '@campfire/shared';
import { describe, expect, it } from 'vitest';
import {
  collectMentionUserIds,
  isLikelyCode,
  DEFAULT_SEARCH_FILTERS,
  EMOJI_SHORTCODES,
  FALLBACK_DISPLAY_NAME,
  GROUP_WINDOW_MS,
  INITIAL_SKELETON_COUNT,
  LOAD_MORE_TOP_THRESHOLD_PX,
  MEMBER_ACTION_MENU_HEIGHT_PX,
  MEMBER_ACTION_MENU_WIDTH_PX,
  MEMBER_ROLE_NAME_COLORS,
  MESSAGE_HIGHLIGHT_DURATION_MS,
  MESSAGE_LINK_PARAM,
  initScrollSettle,
  stepScrollSettle,
  MIN_SEARCH_QUERY_LENGTH,
  MOBILE_LONG_PRESS_DURATION_MS,
  NEAR_BOTTOM_THRESHOLD_PX,
  ROLE_BADGE_COLORS,
  ROLE_COLORS,
  SCROLL_BUTTON_THRESHOLD_PX,
  SEARCH_TO_END_OF_DAY_SUFFIX,
  buildMessageLink,
  buildSearchHighlightPattern,
  buildSearchQueryParams,
  scrollDedupeKey,
  isFileDrag,
  isNewMessageAppend,
  mergeSearchResults,
  resolveSearchResultNavigation,
  type SearchResult,
  canDeleteMessage,
  clampMenuPosition,
  computeEditedContent,
  escapeRegExp,
  findLastOwnEditableMessage,
  formatDate,
  formatFileSize,
  formatFullDateTime,
  formatRelativeTime,
  formatActivityTime,
  formatReplyCountLabel,
  formatSearchResultDateTime,
  dmPartnerId,
  formatTime,
  formatTimeShort,
  getEditTextareaRows,
  contentMentionsCurrentUser,
  getMemberRoleNameColorClass,
  getMessageDisplayName,
  getMessageItemContainerClassName,
  getRoleBadgeClass,
  getRoleColorClass,
  groupMembersByRole,
  isMessageEdited,
  isNearBottom,
  isSameGroup,
  needsDateSeparator,
  partitionMembersByOnline,
  parseMemberSortMode,
  sortMembersBy,
  pickInitialSeenBoundaryId,
  replaceEmojiShortcodes,
  shouldShowNewLine,
  shouldShowRoleBadge,
  shouldShowScrollButton,
  shouldTriggerLoadMore,
  sortRoleKeysByOrder,
  type SearchFilters,
} from './_lib';

function buildMsg(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 'm1',
    channelId: 'c1',
    userId: 'u1',
    userName: 'Alice',
    content: 'hi',
    createdAt: '2026-05-09T01:00:00.000Z',
    updatedAt: '2026-05-09T01:00:00.000Z',
    ...overrides,
  } as MessageDto;
}

describe('formatTime', () => {
  it('delegates to ko-KR toLocaleTimeString hour/minute 2-digit', () => {
    const iso = '2026-05-09T04:07:00.000Z';
    expect(formatTime(iso)).toBe(
      new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    );
  });
});

describe('formatFullDateTime', () => {
  it('delegates to ko-KR toLocaleString with full year/month/day + h:m:s', () => {
    const iso = '2026-05-09T04:07:33.000Z';
    expect(formatFullDateTime(iso)).toBe(
      new Date(iso).toLocaleString('ko-KR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  });
});

describe('formatTimeShort', () => {
  it('zero-pads single-digit hour and minute (24-hour)', () => {
    const noon = new Date(2026, 4, 9, 1, 5, 0);
    expect(formatTimeShort(noon.toISOString())).toBe('01:05');
  });

  it('renders 23:59 without padding artifacts', () => {
    const late = new Date(2026, 4, 9, 23, 59, 0);
    expect(formatTimeShort(late.toISOString())).toBe('23:59');
  });

  it('always uses 24-hour clock (afternoon != AM/PM string)', () => {
    const pm = new Date(2026, 4, 9, 14, 8, 0);
    const out = formatTimeShort(pm.toISOString());
    expect(out).toBe('14:08');
    expect(out).not.toMatch(/오전|오후|AM|PM/i);
  });
});

describe('formatDate', () => {
  it('delegates to ko-KR toLocaleDateString with full year/month/day', () => {
    const iso = '2026-05-09T01:00:00.000Z';
    expect(formatDate(iso)).toBe(
      new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }),
    );
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-05-09T12:00:00.000Z').getTime();

  it('returns "방금" for < 60 seconds', () => {
    const iso = new Date(now - 30_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('방금');
  });

  it('returns "방금" exactly at 59 seconds (boundary < 60)', () => {
    const iso = new Date(now - 59_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('방금');
  });

  it('switches to "1분 전" exactly at 60 seconds', () => {
    const iso = new Date(now - 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('1분 전');
  });

  it('returns "N분 전" for minutes < 60', () => {
    const iso = new Date(now - 7 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('7분 전');
  });

  it('switches to "1시간 전" exactly at 60 minutes', () => {
    const iso = new Date(now - 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('1시간 전');
  });

  it('returns "N시간 전" up to 23h59m', () => {
    const iso = new Date(now - 23 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('23시간 전');
  });

  it('falls back to absolute formatTime at >= 24 hours', () => {
    const iso = new Date(now - 24 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe(formatTime(iso));
  });

  it('uses Date.now() when no `now` argument supplied', () => {
    // 동일 iso로 호출 직전과 직후 시각 차이는 ms 단위 → 둘 다 "방금"이어야 결정적.
    const iso = new Date().toISOString();
    expect(formatRelativeTime(iso)).toBe('방금');
  });
});

describe('formatActivityTime', () => {
  const now = new Date('2026-05-09T12:00:00.000Z').getTime();

  it('uses relative time within 24h (delegates to formatRelativeTime)', () => {
    const iso = new Date(now - 3 * 60 * 60_000).toISOString();
    expect(formatActivityTime(iso, now)).toBe('3시간 전');
  });

  it('returns "방금" within 24h for very recent', () => {
    expect(formatActivityTime(new Date(now - 10_000).toISOString(), now)).toBe('방금');
  });

  it('shows month/day (no time) at >= 24h in the same year', () => {
    const iso = new Date(now - 25 * 60 * 60_000).toISOString(); // 2026-05-08
    const out = formatActivityTime(iso, now);
    expect(out).toMatch(/월.*일/);
    expect(out).not.toMatch(/오전|오후|:/); // 시각 미포함
  });

  it('includes the year for items from a different year', () => {
    const iso = new Date('2025-12-01T03:00:00.000Z').toISOString();
    const out = formatActivityTime(iso, now);
    expect(out).toMatch(/2025/);
  });
});

describe('ROLE_COLORS / ROLE_BADGE_COLORS', () => {
  const roles = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const;

  it('defines a color for every ClassRole key', () => {
    for (const role of roles) {
      expect(ROLE_COLORS[role]).toMatch(/^text-/);
    }
  });

  it('defines a badge class for every ClassRole key', () => {
    for (const role of roles) {
      expect(ROLE_BADGE_COLORS[role]).toMatch(/^bg-.* text-/);
    }
  });

  it('STUDENT is the only zinc/neutral text color (others are accent hues)', () => {
    expect(ROLE_COLORS.STUDENT).toBe('text-foreground-strong dark:text-foreground-bright');
    for (const role of ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR'] as const) {
      expect(ROLE_COLORS[role]).not.toMatch(/foreground/);
    }
  });
});

describe('getRoleColorClass', () => {
  it('returns the role-specific class for known roles', () => {
    expect(getRoleColorClass('INSTRUCTOR')).toBe(ROLE_COLORS.INSTRUCTOR);
    expect(getRoleColorClass('STUDENT')).toBe(ROLE_COLORS.STUDENT);
  });

  it('returns text-white for unknown role (mapping miss is visually distinct from STUDENT zinc)', () => {
    expect(getRoleColorClass('GHOST')).toBe('text-foreground-strong');
  });

  it('returns text-white for nullish/empty role', () => {
    expect(getRoleColorClass(undefined)).toBe('text-foreground-strong');
    expect(getRoleColorClass(null)).toBe('text-foreground-strong');
    expect(getRoleColorClass('')).toBe('text-foreground-strong');
  });
});

describe('getRoleBadgeClass', () => {
  it('returns the role-specific class for known roles', () => {
    expect(getRoleBadgeClass('MANAGER')).toBe(ROLE_BADGE_COLORS.MANAGER);
    expect(getRoleBadgeClass('STUDENT')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });

  it('falls back to STUDENT (neutral zinc) for unknown role', () => {
    expect(getRoleBadgeClass('GHOST')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });

  it('falls back to STUDENT for nullish/empty role', () => {
    expect(getRoleBadgeClass(undefined)).toBe(ROLE_BADGE_COLORS.STUDENT);
    expect(getRoleBadgeClass(null)).toBe(ROLE_BADGE_COLORS.STUDENT);
    expect(getRoleBadgeClass('')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });
});

describe('isSameGroup', () => {
  it('returns false when prev is undefined (first message in list)', () => {
    expect(isSameGroup(undefined, buildMsg())).toBe(false);
  });

  it('returns true for optimistic temp- message with empty userId (race-protection)', () => {
    const prev = buildMsg({ id: 'm1', userId: 'u1' });
    const curr = buildMsg({ id: 'temp-x', userId: '', createdAt: '2026-05-09T01:00:00.500Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('returns false for temp- message with populated userId that mismatches prev', () => {
    const prev = buildMsg({ userId: 'u1' });
    const curr = buildMsg({ id: 'temp-x', userId: 'u2', createdAt: '2026-05-09T01:00:00.500Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns false when userId differs even within window', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u2', createdAt: '2026-05-09T01:01:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns true when same userId and within 5-minute window', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:04:59.000Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('returns false when same userId but exactly at the window boundary (5 min — strict <)', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:05:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns false when same userId but window exceeded', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:10:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('compares absolute time diff so out-of-order messages still group', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:05:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:01:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('respects custom groupWindowMs override', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:30.000Z' });
    // 60s window — 30s diff fits.
    expect(isSameGroup(prev, curr, 60_000)).toBe(true);
    // 10s window — 30s diff exceeds.
    expect(isSameGroup(prev, curr, 10_000)).toBe(false);
  });
});

describe('GROUP_WINDOW_MS', () => {
  it('is 5 minutes in ms (race-flicker prevention budget)', () => {
    expect(GROUP_WINDOW_MS).toBe(5 * 60 * 1000);
  });
});

describe('MESSAGE_HIGHLIGHT_DURATION_MS', () => {
  it('CSS highlight-flash 애니메이션(2000ms)과 일치 — 깜빡임이 잘리거나 늘어지지 않게', () => {
    expect(MESSAGE_HIGHLIGHT_DURATION_MS).toBe(2000);
  });
});

describe('scroll settle (점프 도착 감지)', () => {
  const T0 = 1000;
  const F = 16; // ~16ms/frame

  it('스크롤이 아직 안 움직인 초반(minSettleMs 전)엔 도착으로 인정 안 함 (premature-stable 방지)', () => {
    let s = initScrollSettle(500, T0);
    // 같은 위치(미이동)로 5프레임 = 80ms < 120ms → stableFrames가 차도 arrived=false 이어야 함
    for (let i = 1; i <= 5; i++) {
      const r = stepScrollSettle(s, 500, T0 + i * F);
      s = r.state;
      expect(r.arrived).toBe(false);
    }
  });

  it('이동을 관찰한 뒤 안정되면(연속 3프레임) 도착', () => {
    let s = initScrollSettle(500, T0);
    s = stepScrollSettle(s, 600, T0 + F).state;       // 이동
    s = stepScrollSettle(s, 800, T0 + 2 * F).state;   // 이동
    let r = stepScrollSettle(s, 800, T0 + 3 * F); s = r.state; expect(r.arrived).toBe(false); // 안정1
    r = stepScrollSettle(s, 800, T0 + 4 * F); s = r.state; expect(r.arrived).toBe(false);     // 안정2
    r = stepScrollSettle(s, 800, T0 + 5 * F); s = r.state; expect(r.arrived).toBe(true);      // 안정3 + hasMoved
  });

  it('이미 가운데(미이동)면 minSettleMs 경과 후 안정 시 도착', () => {
    let s = initScrollSettle(500, T0);
    let r = stepScrollSettle(s, 500, T0 + 130); s = r.state; expect(r.arrived).toBe(false); // stable1, elapsed>120
    r = stepScrollSettle(s, 500, T0 + 146); s = r.state; expect(r.arrived).toBe(false);     // stable2
    r = stepScrollSettle(s, 500, T0 + 162); s = r.state; expect(r.arrived).toBe(true);      // stable3 → 도착
  });

  it('타임아웃 초과 시 강제 도착(계속 움직여도)', () => {
    const s = initScrollSettle(500, T0);
    const r = stepScrollSettle(s, 520, T0 + 1600); // 이동 중이어도 timeout(1500) 초과
    expect(r.arrived).toBe(true);
  });
});

describe('needsDateSeparator', () => {
  it('returns true when prev is undefined (first message in list)', () => {
    expect(needsDateSeparator(undefined, buildMsg())).toBe(true);
  });

  it('returns true when prev and curr fall on different local-locale dates', () => {
    // Local Date 생성으로 호스트 타임존 영향 제거 — KST/UTC/PST 어디서 돌아도 두 날짜가 다르도록.
    const prev = buildMsg({ createdAt: new Date(2026, 4, 8, 12, 0).toISOString() });
    const curr = buildMsg({ createdAt: new Date(2026, 4, 9, 12, 0).toISOString() });
    expect(needsDateSeparator(prev, curr)).toBe(true);
  });

  it('returns false when prev and curr fall on the same local-locale date', () => {
    const prev = buildMsg({ createdAt: new Date(2026, 4, 9, 1, 0).toISOString() });
    const curr = buildMsg({ createdAt: new Date(2026, 4, 9, 23, 30).toISOString() });
    expect(needsDateSeparator(prev, curr)).toBe(false);
  });
});

describe('EMOJI_SHORTCODES', () => {
  it('exposes the well-known thumbsup mapping', () => {
    expect(EMOJI_SHORTCODES[':thumbsup:']).toBe('👍');
  });

  it('uses lowercase :colon-wrapped: keys', () => {
    for (const key of Object.keys(EMOJI_SHORTCODES)) {
      expect(key.startsWith(':')).toBe(true);
      expect(key.endsWith(':')).toBe(true);
      expect(key).toBe(key.toLowerCase());
    }
  });

  it('maps every key to a non-empty string value', () => {
    for (const value of Object.values(EMOJI_SHORTCODES)) {
      expect(typeof value).toBe('string');
      expect(value.length).toBeGreaterThan(0);
    }
  });
});

describe('replaceEmojiShortcodes', () => {
  it('returns empty string for empty input', () => {
    expect(replaceEmojiShortcodes('')).toBe('');
  });

  it('passes through text without any shortcode unchanged', () => {
    expect(replaceEmojiShortcodes('hello world')).toBe('hello world');
  });

  it('replaces a single known shortcode', () => {
    expect(replaceEmojiShortcodes(':thumbsup:')).toBe('👍');
  });

  it('replaces multiple distinct shortcodes within one string', () => {
    expect(replaceEmojiShortcodes(':fire: :rocket:')).toBe('🔥 🚀');
  });

  it('replaces every occurrence of the same shortcode', () => {
    expect(replaceEmojiShortcodes(':heart::heart:')).toBe('❤️❤️');
  });

  it('leaves unknown :word: shortcodes intact (preserves user typos / colon usage)', () => {
    expect(replaceEmojiShortcodes(':notarealemoji:')).toBe(':notarealemoji:');
  });

  it('leaves shortcodes-with-spaces alone (regex requires :word:)', () => {
    expect(replaceEmojiShortcodes(': thumbsup :')).toBe(': thumbsup :');
  });

  it('replaces shortcodes embedded in surrounding text', () => {
    expect(replaceEmojiShortcodes('great work :clap: team')).toBe('great work 👏 team');
  });

  it('handles digit-suffixed keys like :100:', () => {
    expect(replaceEmojiShortcodes('score :100:')).toBe('score 💯');
  });

  it('코드 펜스(```) 안의 shortcode는 보존한다', () => {
    expect(replaceEmojiShortcodes('```\nconst x = ":fire:"; // :bug:\n```')).toBe('```\nconst x = ":fire:"; // :bug:\n```');
  });

  it('인라인 코드(`) 안의 shortcode는 보존한다', () => {
    expect(replaceEmojiShortcodes('use `:fire:` here')).toBe('use `:fire:` here');
  });

  it('코드 밖 shortcode는 치환하고 코드 안은 보존한다 (혼합)', () => {
    expect(replaceEmojiShortcodes(':fire: ```\n:bug:\n``` :rocket:')).toBe('🔥 ```\n:bug:\n``` 🚀');
  });

  it('커스텀 이모지 이름은 빌트인 숏코드보다 우선해 보존된다', () => {
    expect(replaceEmojiShortcodes(':fire:', new Set(['fire']))).toBe(':fire:');
  });
  it('커스텀 집합에 없으면 기존대로 빌트인 치환', () => {
    expect(replaceEmojiShortcodes(':fire:', new Set(['party']))).toBe('🔥');
  });
});

describe('formatFileSize', () => {
  it('renders zero bytes as "0B"', () => {
    expect(formatFileSize(0)).toBe('0B');
  });

  it('renders sub-KiB sizes in raw bytes with no decimal', () => {
    expect(formatFileSize(1)).toBe('1B');
    expect(formatFileSize(512)).toBe('512B');
    expect(formatFileSize(1023)).toBe('1023B');
  });

  it('renders >=1KiB but <1MiB in KB rounded to integer', () => {
    expect(formatFileSize(1024)).toBe('1KB');
    expect(formatFileSize(1024 * 10)).toBe('10KB');
    // 1500 / 1024 = 1.46... → rounded to "1KB"
    expect(formatFileSize(1500)).toBe('1KB');
  });

  it('renders >=1MiB in MB with one decimal place', () => {
    expect(formatFileSize(1024 * 1024)).toBe('1.0MB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5MB');
    expect(formatFileSize(10 * 1024 * 1024)).toBe('10.0MB');
  });

  it('handles boundary at exactly 1024 bytes (lower bound of KB tier)', () => {
    expect(formatFileSize(1023)).toBe('1023B');
    expect(formatFileSize(1024)).toBe('1KB');
  });

  it('handles boundary at exactly 1MiB (lower bound of MB tier)', () => {
    expect(formatFileSize(1024 * 1024 - 1)).toBe('1024KB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0MB');
  });
});

describe('MESSAGE_LINK_PARAM', () => {
  it('is the canonical "msg" query key (matches notification deep-link / link-copy callers)', () => {
    expect(MESSAGE_LINK_PARAM).toBe('msg');
  });
});

describe('buildMessageLink', () => {
  it('composes origin + pathname + ?msg=<id>', () => {
    expect(buildMessageLink('https://app.example.com', '/channels/c1/ch2', 'msg-7')).toBe(
      'https://app.example.com/channels/c1/ch2?msg=msg-7',
    );
  });

  it('uses MESSAGE_LINK_PARAM as the query key (no drift between callers)', () => {
    const link = buildMessageLink('https://x', '/p', 'abc');
    expect(link).toContain(`?${MESSAGE_LINK_PARAM}=abc`);
  });

  it('preserves a path with no leading channel segments', () => {
    expect(buildMessageLink('https://x', '/', 'm1')).toBe('https://x/?msg=m1');
  });

  it('preserves opaque temp- ids without escaping', () => {
    // 옵티미스틱 메시지 링크는 호출 측에서 isOptimisticMessageId 가드로 차단되지만,
    // 함수 자체는 어떤 id든 그대로 합성한다 — encodeURIComponent를 끼우면 매칭이 깨진다.
    expect(buildMessageLink('https://x', '/p', 'temp-1234')).toBe('https://x/p?msg=temp-1234');
  });
});

describe('isNearBottom', () => {
  it('returns true when distance is strictly less than the threshold (default 100)', () => {
    expect(isNearBottom(0)).toBe(true);
    expect(isNearBottom(99)).toBe(true);
  });

  it('returns false at exactly the threshold (strict <)', () => {
    expect(isNearBottom(NEAR_BOTTOM_THRESHOLD_PX)).toBe(false);
  });

  it('returns false beyond the threshold', () => {
    expect(isNearBottom(NEAR_BOTTOM_THRESHOLD_PX + 1)).toBe(false);
    expect(isNearBottom(500)).toBe(false);
  });

  it('respects custom threshold override', () => {
    expect(isNearBottom(50, 100)).toBe(true);
    expect(isNearBottom(150, 100)).toBe(false);
    // 임계가 줄면 같은 거리에서 false로 바뀐다.
    expect(isNearBottom(75, 50)).toBe(false);
  });

  it('exposes default threshold as constant for hysteresis docs', () => {
    expect(NEAR_BOTTOM_THRESHOLD_PX).toBe(100);
  });
});

describe('shouldShowScrollButton', () => {
  it('returns false at or below the threshold (default 300)', () => {
    expect(shouldShowScrollButton(0)).toBe(false);
    expect(shouldShowScrollButton(SCROLL_BUTTON_THRESHOLD_PX)).toBe(false);
  });

  it('returns true beyond the threshold (strict >)', () => {
    expect(shouldShowScrollButton(SCROLL_BUTTON_THRESHOLD_PX + 1)).toBe(true);
    expect(shouldShowScrollButton(1_000)).toBe(true);
  });

  it('respects custom threshold override', () => {
    expect(shouldShowScrollButton(150, 100)).toBe(true);
    expect(shouldShowScrollButton(50, 100)).toBe(false);
  });

  it('keeps a hysteresis gap with NEAR_BOTTOM_THRESHOLD_PX (button shown threshold > near-bottom threshold)', () => {
    // 두 임계가 같으면 사용자가 100px 근처에서 작은 스크롤만 해도 버튼이 깜박인다.
    expect(SCROLL_BUTTON_THRESHOLD_PX).toBeGreaterThan(NEAR_BOTTOM_THRESHOLD_PX);
  });
});

describe('shouldTriggerLoadMore', () => {
  it('returns true when scrollTop is strictly less than the threshold (default 50)', () => {
    expect(shouldTriggerLoadMore(0)).toBe(true);
    expect(shouldTriggerLoadMore(49)).toBe(true);
  });

  it('returns false at exactly the threshold (strict <)', () => {
    expect(shouldTriggerLoadMore(LOAD_MORE_TOP_THRESHOLD_PX)).toBe(false);
  });

  it('returns false beyond the threshold', () => {
    expect(shouldTriggerLoadMore(200)).toBe(false);
  });

  it('respects custom threshold override', () => {
    expect(shouldTriggerLoadMore(30, 100)).toBe(true);
    expect(shouldTriggerLoadMore(150, 100)).toBe(false);
  });
});

describe('findLastOwnEditableMessage', () => {
  // messages는 최신순 정렬 (messages[0]이 가장 최근)
  const own = (id: string, extras: Partial<MessageDto> = {}) =>
    buildMsg({ id, userId: 'me', ...extras });
  const other = (id: string) => buildMsg({ id, userId: 'other' });

  it('returns undefined for empty message list', () => {
    expect(findLastOwnEditableMessage([], 'me')).toBeUndefined();
  });

  it('returns undefined when currentUserId is empty (no signed-in user)', () => {
    expect(findLastOwnEditableMessage([own('m1')], '')).toBeUndefined();
  });

  it('returns undefined when no message belongs to current user', () => {
    expect(findLastOwnEditableMessage([other('m1'), other('m2')], 'me')).toBeUndefined();
  });

  it('returns the latest stable own message (messages[0]에서 검색 시작)', () => {
    const msgs = [own('m3'), other('o1'), own('m2'), own('m1')];
    expect(findLastOwnEditableMessage(msgs, 'me')?.id).toBe('m3');
  });

  it('skips optimistic temp- own messages (편집은 ack 후에만)', () => {
    const msgs = [own('temp-1'), own('m1')];
    expect(findLastOwnEditableMessage(msgs, 'me')?.id).toBe('m1');
  });

  it('skips failed- own messages (재시도/삭제만 가능, 편집 불가)', () => {
    const msgs = [own('failed-temp-1'), own('m1')];
    expect(findLastOwnEditableMessage(msgs, 'me')?.id).toBe('m1');
  });

  it('skips both temp- and failed- entries before another user’s message', () => {
    // temp/failed 가 messages[0..1]을 채우고 있어도 유저의 가장 최근 stable 메시지를 찾아야 함.
    const msgs = [own('temp-9'), own('failed-temp-8'), other('o1'), own('m7')];
    expect(findLastOwnEditableMessage(msgs, 'me')?.id).toBe('m7');
  });

  it('returns undefined when only optimistic/failed own messages exist', () => {
    const msgs = [own('temp-1'), own('failed-temp-2')];
    expect(findLastOwnEditableMessage(msgs, 'me')).toBeUndefined();
  });
});

describe('FALLBACK_DISPLAY_NAME', () => {
  it('is the canonical own-user fallback "나"', () => {
    expect(FALLBACK_DISPLAY_NAME).toBe('나');
  });
});

describe('getMessageDisplayName', () => {
  it('returns the userName when populated', () => {
    expect(getMessageDisplayName('Alice')).toBe('Alice');
  });

  it('returns "나" fallback when userName is empty string', () => {
    expect(getMessageDisplayName('')).toBe(FALLBACK_DISPLAY_NAME);
  });

  it('returns "나" fallback when userName is null (server hasn\'t hydrated own optimistic msg yet)', () => {
    expect(getMessageDisplayName(null)).toBe(FALLBACK_DISPLAY_NAME);
  });

  it('returns "나" fallback when userName is undefined', () => {
    expect(getMessageDisplayName(undefined)).toBe(FALLBACK_DISPLAY_NAME);
  });

  it('preserves whitespace-only names verbatim (does NOT trim — backend invariant: 공백명 자체가 유효 사용자)', () => {
    // 공백만 있는 이름은 사실상 발생하지 않지만 함수는 boolean 길이 검사만 한다.
    expect(getMessageDisplayName(' ')).toBe(' ');
  });
});

describe('isMessageEdited', () => {
  it('returns false when createdAt === updatedAt (Prisma sets identical ts on INSERT)', () => {
    const msg = buildMsg({
      createdAt: '2026-05-09T01:00:00.000Z',
      updatedAt: '2026-05-09T01:00:00.000Z',
    });
    expect(isMessageEdited(msg)).toBe(false);
  });

  it('returns true when updatedAt differs from createdAt by even one ms', () => {
    const msg = buildMsg({
      createdAt: '2026-05-09T01:00:00.000Z',
      updatedAt: '2026-05-09T01:00:00.001Z',
    });
    expect(isMessageEdited(msg)).toBe(true);
  });

  it('returns true for a typical user-edit gap of seconds', () => {
    const msg = buildMsg({
      createdAt: '2026-05-09T01:00:00.000Z',
      updatedAt: '2026-05-09T01:00:30.000Z',
    });
    expect(isMessageEdited(msg)).toBe(true);
  });

  it('accepts the bare {createdAt, updatedAt} pick shape (call sites can pass partial)', () => {
    expect(
      isMessageEdited({ createdAt: '2026-05-09T01:00:00.000Z', updatedAt: '2026-05-09T01:00:00.000Z' }),
    ).toBe(false);
  });
});

describe('canDeleteMessage', () => {
  it('returns true when the user is the owner regardless of role', () => {
    expect(canDeleteMessage(true, 'STUDENT')).toBe(true);
    expect(canDeleteMessage(true, '')).toBe(true);
    expect(canDeleteMessage(true, 'MENTOR')).toBe(true);
  });

  it('returns true for system ADMIN even if not owner', () => {
    expect(canDeleteMessage(false, 'ADMIN')).toBe(true);
  });

  it('returns true for MANAGER even if not owner', () => {
    expect(canDeleteMessage(false, 'MANAGER')).toBe(true);
  });

  it('returns false for INSTRUCTOR/ASSISTANT even if not owner (매니저 전용)', () => {
    expect(canDeleteMessage(false, 'INSTRUCTOR')).toBe(false);
    expect(canDeleteMessage(false, 'ASSISTANT')).toBe(false);
  });

  it('returns false for non-owner MENTOR (mentor cannot delete others\' messages)', () => {
    expect(canDeleteMessage(false, 'MENTOR')).toBe(false);
  });

  it('returns false for non-owner STUDENT', () => {
    expect(canDeleteMessage(false, 'STUDENT')).toBe(false);
  });

  it('returns false for unknown role + non-owner', () => {
    expect(canDeleteMessage(false, 'GHOST')).toBe(false);
    expect(canDeleteMessage(false, '')).toBe(false);
  });
});

describe('shouldShowRoleBadge', () => {
  it('returns true for INSTRUCTOR/ASSISTANT/MANAGER/MENTOR (badges users want to see)', () => {
    expect(shouldShowRoleBadge('INSTRUCTOR')).toBe(true);
    expect(shouldShowRoleBadge('ASSISTANT')).toBe(true);
    expect(shouldShowRoleBadge('MANAGER')).toBe(true);
    expect(shouldShowRoleBadge('MENTOR')).toBe(true);
  });

  it('returns false for STUDENT (vast majority — visual noise)', () => {
    expect(shouldShowRoleBadge('STUDENT')).toBe(false);
  });

  it('returns false for nullish/empty role', () => {
    expect(shouldShowRoleBadge(null)).toBe(false);
    expect(shouldShowRoleBadge(undefined)).toBe(false);
    expect(shouldShowRoleBadge('')).toBe(false);
  });

  it('returns false for unknown role (typo / cross-system enum miss)', () => {
    expect(shouldShowRoleBadge('GHOST')).toBe(false);
  });

  it('returns false for case-mismatched role (enum keys are uppercase only)', () => {
    expect(shouldShowRoleBadge('instructor')).toBe(false);
  });
});

describe('getEditTextareaRows', () => {
  it('returns 2 for empty content (1 line + 1 caret room)', () => {
    expect(getEditTextareaRows('')).toBe(2);
  });

  it('returns 2 for single-line content', () => {
    expect(getEditTextareaRows('hello')).toBe(2);
  });

  it('returns lineCount + 1 below the cap', () => {
    expect(getEditTextareaRows('a\nb')).toBe(3);
    expect(getEditTextareaRows('a\nb\nc')).toBe(4);
  });

  it('caps at the default max of 8 rows', () => {
    const many = Array.from({ length: 20 }).map((_, i) => `line ${i}`).join('\n');
    expect(getEditTextareaRows(many)).toBe(8);
  });

  it('respects custom max override', () => {
    expect(getEditTextareaRows('a\nb\nc\nd\ne', 3)).toBe(3);
    expect(getEditTextareaRows('a\nb', 10)).toBe(3);
  });

  it('treats trailing newline as an extra line (split semantics)', () => {
    // 'a\n'.split('\n') => ['a', ''] → length 2 → +1 → 3
    expect(getEditTextareaRows('a\n')).toBe(3);
  });
});

describe('computeEditedContent', () => {
  it('returns null for empty input (no-op edit, blocks blanking the message)', () => {
    expect(computeEditedContent('', 'hello')).toBeNull();
  });

  it('returns null for whitespace-only input (trim → empty)', () => {
    expect(computeEditedContent('   ', 'hello')).toBeNull();
    expect(computeEditedContent('\n\n', 'hello')).toBeNull();
  });

  it('returns null when trimmed value equals the original (no-op edit, no server call)', () => {
    expect(computeEditedContent('hello', 'hello')).toBeNull();
  });

  it('returns null when only surrounding whitespace differs (trim normalises before compare)', () => {
    expect(computeEditedContent('  hello  ', 'hello')).toBeNull();
  });

  it('returns the trimmed value when content differs', () => {
    expect(computeEditedContent('hi there', 'hello')).toBe('hi there');
  });

  it('returns the trimmed value (strips leading/trailing whitespace before submit)', () => {
    expect(computeEditedContent('  hi there  ', 'hello')).toBe('hi there');
  });

  it('preserves internal whitespace (only outer is trimmed)', () => {
    expect(computeEditedContent('  hi  there  ', 'hello')).toBe('hi  there');
  });
});

describe('shouldShowNewLine', () => {
  it('returns false when newLineAfterMsgId is null (no NEW marker active)', () => {
    expect(shouldShowNewLine('m1', null)).toBe(false);
  });

  it('returns false when prevMsgId is undefined (first message in list — never has NEW above it)', () => {
    expect(shouldShowNewLine(undefined, 'm1')).toBe(false);
  });

  it('returns false when both inputs are missing', () => {
    expect(shouldShowNewLine(undefined, null)).toBe(false);
  });

  it('returns true when prev id matches the seen-boundary id', () => {
    expect(shouldShowNewLine('m1', 'm1')).toBe(true);
  });

  it('returns false when prev id differs from boundary id', () => {
    expect(shouldShowNewLine('m1', 'm2')).toBe(false);
  });

  it('rejects empty-string prev id (defensive — prev?.id should never be "")', () => {
    // 빈 문자열은 truthy check에 의해 falsy. 사용자에게 NEW 라인이 깜빡이지 않게 한다.
    expect(shouldShowNewLine('', 'm1')).toBe(false);
  });
});

describe('pickInitialSeenBoundaryId', () => {
  it('returns undefined for empty list', () => {
    expect(pickInitialSeenBoundaryId([])).toBeUndefined();
  });

  it('returns the last (newest) id when it is stable', () => {
    const msgs = [buildMsg({ id: 'm1' }), buildMsg({ id: 'm2' }), buildMsg({ id: 'm3' })];
    expect(pickInitialSeenBoundaryId(msgs)).toBe('m3');
  });

  it('returns undefined when the last message is optimistic (temp-) — boundary deferred until ack', () => {
    const msgs = [buildMsg({ id: 'm1' }), buildMsg({ id: 'temp-9' })];
    expect(pickInitialSeenBoundaryId(msgs)).toBeUndefined();
  });

  it('returns undefined when the last message is failed (failed-) — never set boundary on failure', () => {
    const msgs = [buildMsg({ id: 'm1' }), buildMsg({ id: 'failed-temp-9' })];
    expect(pickInitialSeenBoundaryId(msgs)).toBeUndefined();
  });

  it('does not look back further than the last entry (mid-list optimistic does not affect result)', () => {
    // 옵티미스틱이 list 중간에 있어도 마지막이 stable이면 그대로 반환.
    const msgs = [buildMsg({ id: 'm1' }), buildMsg({ id: 'temp-2' }), buildMsg({ id: 'm3' })];
    expect(pickInitialSeenBoundaryId(msgs)).toBe('m3');
  });
});

describe('MessageList timing/layout constants', () => {
  it('MOBILE_LONG_PRESS_DURATION_MS는 일반 탭(<300ms)과 구분되도록 충분한 임계', () => {
    // OS 표준 long-press가 보통 500ms 전후 — 일반 탭/스와이프와 충분히 구분되어야 한다.
    expect(MOBILE_LONG_PRESS_DURATION_MS).toBeGreaterThanOrEqual(300);
    expect(MOBILE_LONG_PRESS_DURATION_MS).toBeLessThanOrEqual(1000);
  });

  it('INITIAL_SKELETON_COUNT는 첫 화면 placeholder로 충분한 양 (>=4)', () => {
    expect(INITIAL_SKELETON_COUNT).toBeGreaterThanOrEqual(4);
    expect(Number.isInteger(INITIAL_SKELETON_COUNT)).toBe(true);
  });
});

describe('formatReplyCountLabel', () => {
  it('카운트가 라벨 앞에 한국어 단위와 함께 표시된다', () => {
    expect(formatReplyCountLabel(1)).toBe('1개의 답글');
    expect(formatReplyCountLabel(3)).toBe('3개의 답글');
    expect(formatReplyCountLabel(42)).toBe('42개의 답글');
  });

  it('큰 숫자도 그대로 직렬화된다 (locale 분리자 없이)', () => {
    // 라벨은 사용자에게 카운트 자체를 그대로 보여주는 컨텍스트 — 로컬 천단위 구분자는 의도적으로 미적용.
    expect(formatReplyCountLabel(1234)).toBe('1234개의 답글');
  });
});

describe('getMessageItemContainerClassName', () => {
  function build(overrides: Partial<Parameters<typeof getMessageItemContainerClassName>[0]> = {}) {
    return getMessageItemContainerClassName({
      isGroupStart: false,
      hasAttachments: false,
      isOptimistic: false,
      isFailed: false,
      isHighlighted: false,
      ...overrides,
    });
  }

  it('항상 공통 베이스 클래스 (group, relative, hover bg)를 포함한다', () => {
    const cls = build();
    expect(cls).toContain('group');
    expect(cls).toContain('relative');
    expect(cls).toContain('hover:bg-foreground/[0.03]');
    expect(cls).toContain('rounded');
    expect(cls).toContain('px-2');
    expect(cls).toContain('transition-colors');
  });

  it('isGroupStart=true → 그룹 시작 마진(mt-3 pt-1), false → 그룹 내부(pt-px)', () => {
    expect(build({ isGroupStart: true })).toContain('mt-3 pt-1');
    expect(build({ isGroupStart: true })).not.toContain('pt-px');
    const inner = build({ isGroupStart: false });
    expect(inner).toContain('pt-px');
    expect(inner).not.toContain('mt-3');
  });

  it('hasAttachments=true → pb-1.5 (첨부 카드 정렬), false → pb-1 (기본 하단 여백 4px)', () => {
    expect(build({ hasAttachments: true })).toContain('pb-1.5');
    const noAtt = build({ hasAttachments: false });
    expect(noAtt).toContain('pb-1');
    expect(noAtt).not.toContain('pb-1.5');
  });

  it('isOptimistic=true → opacity-50 (전송 중 시각화), false → 미적용', () => {
    expect(build({ isOptimistic: true })).toContain('opacity-50');
    expect(build({ isOptimistic: false })).not.toContain('opacity-50');
  });

  it('isFailed=true → 좌측 빨간 보더 + 옅은 빨강 배경', () => {
    const cls = build({ isFailed: true });
    expect(cls).toContain('border-l-2');
    expect(cls).toContain('border-red-500/50');
    expect(cls).toContain('bg-red-950/10');
  });

  it('isFailed=false → 빨간 표시 없음', () => {
    const cls = build({ isFailed: false });
    expect(cls).not.toContain('border-red-500/50');
    expect(cls).not.toContain('bg-red-950/10');
  });

  it('isHighlighted=true → animate-highlight-flash, false → 미적용', () => {
    expect(build({ isHighlighted: true })).toContain('animate-highlight-flash');
    expect(build({ isHighlighted: false })).not.toContain('animate-highlight-flash');
  });

  it('모든 조건이 동시에 true이면 모든 modifier가 함께 적용된다', () => {
    const cls = build({
      isGroupStart: true,
      hasAttachments: true,
      isOptimistic: true,
      isFailed: true,
      isHighlighted: true,
    });
    expect(cls).toContain('mt-3 pt-1');
    expect(cls).toContain('pb-1.5');
    expect(cls).toContain('opacity-50');
    expect(cls).toContain('border-red-500/50');
    expect(cls).toContain('animate-highlight-flash');
  });

  it('동일 입력은 동일 className 반환 (순수 함수, 안정적인 토큰 순서)', () => {
    const a = build({ isGroupStart: true, isFailed: true });
    const b = build({ isGroupStart: true, isFailed: true });
    expect(a).toBe(b);
  });

  it('인접 토큰 사이는 단일 공백, 양 끝 공백 없음', () => {
    const cls = build({ isGroupStart: true, isHighlighted: true });
    expect(cls.startsWith(' ')).toBe(false);
    expect(cls.endsWith(' ')).toBe(false);
    expect(cls).not.toMatch(/ {2,}/);
  });

  it('isGroupStart과 그룹 내부는 상호 배타 — pt-1과 pt-px이 동시에 나오지 않는다', () => {
    // 같은 padding-top 속성을 두 번 지정하면 Tailwind가 후자 적용으로 잘못된 결과 생길 수 있음.
    const start = build({ isGroupStart: true });
    expect(start.includes('pt-1') && start.includes('pt-px')).toBe(false);
    const inner = build({ isGroupStart: false });
    expect(inner.includes('pt-1') && inner.includes('pt-px')).toBe(false);
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// SearchModal helpers
// ──────────────────────────────────────────────────────────────────────────────

describe('search constants', () => {
  it('MIN_SEARCH_QUERY_LENGTH는 2 (UI 힌트와 동기화)', () => {
    expect(MIN_SEARCH_QUERY_LENGTH).toBe(2);
  });

  it('SEARCH_TO_END_OF_DAY_SUFFIX는 23:59:59.999Z', () => {
    expect(SEARCH_TO_END_OF_DAY_SUFFIX).toBe('T23:59:59.999Z');
  });

  it('DEFAULT_SEARCH_FILTERS는 모든 필터가 비활성', () => {
    expect(DEFAULT_SEARCH_FILTERS).toEqual({ channel: '', from: '', to: '', hasAttachments: false, userId: '' });
  });
});

describe('escapeRegExp', () => {
  it('정규식 메타문자를 backslash로 escape한다', () => {
    expect(escapeRegExp('.')).toBe('\\.');
    expect(escapeRegExp('*')).toBe('\\*');
    expect(escapeRegExp('+')).toBe('\\+');
    expect(escapeRegExp('?')).toBe('\\?');
    expect(escapeRegExp('^')).toBe('\\^');
    expect(escapeRegExp('$')).toBe('\\$');
    expect(escapeRegExp('{')).toBe('\\{');
    expect(escapeRegExp('}')).toBe('\\}');
    expect(escapeRegExp('(')).toBe('\\(');
    expect(escapeRegExp(')')).toBe('\\)');
    expect(escapeRegExp('|')).toBe('\\|');
    expect(escapeRegExp('[')).toBe('\\[');
    expect(escapeRegExp(']')).toBe('\\]');
    expect(escapeRegExp('\\')).toBe('\\\\');
  });

  it('일반 문자는 그대로 둔다 (한글/숫자/영문)', () => {
    expect(escapeRegExp('hello world')).toBe('hello world');
    expect(escapeRegExp('한글 123')).toBe('한글 123');
  });

  it('escape 결과가 RegExp 생성자에서 안전 (literal 매칭 보장)', () => {
    const literal = 'a.b*c';
    const re = new RegExp(escapeRegExp(literal));
    expect(re.test('a.b*c')).toBe(true);
    expect(re.test('axbyc')).toBe(false); // `.` 와 `*`이 메타로 작동하지 않음
  });

  it('빈 문자열은 빈 문자열 반환', () => {
    expect(escapeRegExp('')).toBe('');
  });
});

describe('buildSearchHighlightPattern', () => {
  it('공백으로 split된 토큰 중 길이 ≥ 2만 살린다', () => {
    const re = buildSearchHighlightPattern('a hello b world');
    expect(re).not.toBeNull();
    // 'a'/'b'는 길이 1이라 빠진다 — 'hello'/'world'만 매칭
    expect('hello'.match(re!)).not.toBeNull();
    expect('world'.match(re!)).not.toBeNull();
    expect('a'.match(re!)).toBeNull();
    expect('b'.match(re!)).toBeNull();
  });

  it('모든 토큰이 1글자라 살아남는 게 없으면 null 반환', () => {
    expect(buildSearchHighlightPattern('a b c')).toBeNull();
    expect(buildSearchHighlightPattern('')).toBeNull();
    expect(buildSearchHighlightPattern('   ')).toBeNull();
  });

  it('대소문자 무시 (gi flag) — Hello/HELLO 모두 매칭', () => {
    const re = buildSearchHighlightPattern('hello');
    expect(re!.flags).toContain('i');
    expect(re!.flags).toContain('g');
    expect('Hello'.match(re!)).not.toBeNull();
    expect('HELLO'.match(re!)).not.toBeNull();
  });

  it('정규식 메타문자 토큰은 escape되어 literal 매칭', () => {
    const re = buildSearchHighlightPattern('C++ a.b');
    expect(re).not.toBeNull();
    expect('C++'.match(re!)).not.toBeNull();
    expect('a.b'.match(re!)).not.toBeNull();
    // `.`이 임의 문자 매칭으로 작동하지 않음
    expect('axb'.match(re!)).toBeNull();
  });

  it('여러 토큰이 OR(|)로 결합', () => {
    const re = buildSearchHighlightPattern('foo bar');
    expect('foo'.match(re!)).not.toBeNull();
    expect('bar'.match(re!)).not.toBeNull();
    expect('baz'.match(re!)).toBeNull();
  });

  it('minLen 파라미터로 임계 조정 가능 — minLen=1이면 1글자도 살린다', () => {
    const re = buildSearchHighlightPattern('a b c', 1);
    expect(re).not.toBeNull();
    expect('a'.match(re!)).not.toBeNull();
  });

  it('연속 공백/탭/줄바꿈도 split 토큰 분리', () => {
    const re = buildSearchHighlightPattern('hello\t \nworld');
    expect(re).not.toBeNull();
    expect('hello'.match(re!)).not.toBeNull();
    expect('world'.match(re!)).not.toBeNull();
  });
});

describe('buildSearchQueryParams', () => {
  it('q는 항상 포함', () => {
    const p = buildSearchQueryParams('hello', DEFAULT_SEARCH_FILTERS);
    expect(p.get('q')).toBe('hello');
  });

  it('빈 channel/from/to/hasAttachments는 omit', () => {
    const p = buildSearchQueryParams('hello', DEFAULT_SEARCH_FILTERS);
    expect(p.has('channelId')).toBe(false);
    expect(p.has('from')).toBe(false);
    expect(p.has('to')).toBe(false);
    expect(p.has('hasAttachments')).toBe(false);
  });

  it('channel이 truthy면 channelId로 set', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, channel: 'ch-123' };
    const p = buildSearchQueryParams('hello', f);
    expect(p.get('channelId')).toBe('ch-123');
  });

  it('from은 그대로 set', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, from: '2026-05-01' };
    const p = buildSearchQueryParams('hello', f);
    expect(p.get('from')).toBe('2026-05-01');
  });

  it('to는 23:59:59.999Z suffix 부착', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, to: '2026-05-09' };
    const p = buildSearchQueryParams('hello', f);
    expect(p.get('to')).toBe('2026-05-09T23:59:59.999Z');
  });

  it('hasAttachments=true면 문자열 "true"로 set', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, hasAttachments: true };
    const p = buildSearchQueryParams('hello', f);
    expect(p.get('hasAttachments')).toBe('true');
  });

  it('hasAttachments=false면 omit (서버는 query 유무로 판단)', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, hasAttachments: false };
    const p = buildSearchQueryParams('hello', f);
    expect(p.has('hasAttachments')).toBe(false);
  });

  it('모든 필터 동시 — q/channelId/from/to/hasAttachments 모두 set', () => {
    const f: SearchFilters = {
      channel: 'ch-1',
      from: '2026-04-01',
      to: '2026-04-30',
      hasAttachments: true,
      userId: '',
    };
    const p = buildSearchQueryParams('hi', f);
    expect(p.get('q')).toBe('hi');
    expect(p.get('channelId')).toBe('ch-1');
    expect(p.get('from')).toBe('2026-04-01');
    expect(p.get('to')).toBe('2026-04-30T23:59:59.999Z');
    expect(p.get('hasAttachments')).toBe('true');
  });

  it('한글/특수문자 q는 URL-encode', () => {
    const p = buildSearchQueryParams('한글 검색', DEFAULT_SEARCH_FILTERS);
    expect(p.toString()).toContain('q=');
    // URLSearchParams는 + 또는 %20로 공백 인코드 — 둘 다 허용
    expect(p.get('q')).toBe('한글 검색');
  });

  it('ampersand/equals 등 reserved chars는 URLSearchParams가 escape', () => {
    const p = buildSearchQueryParams('a&b=c', DEFAULT_SEARCH_FILTERS);
    // toString에는 reserved char가 percent-encoded되어야 함
    expect(p.toString()).not.toContain('a&b=c');
    // get은 디코드된 원본 값 반환
    expect(p.get('q')).toBe('a&b=c');
  });

  it('userId가 truthy면 userId로 set', () => {
    const f: SearchFilters = { ...DEFAULT_SEARCH_FILTERS, userId: 'u-9' };
    const p = buildSearchQueryParams('hello', f);
    expect(p.get('userId')).toBe('u-9');
  });

  it('userId가 빈 문자열이면 omit', () => {
    const p = buildSearchQueryParams('hello', DEFAULT_SEARCH_FILTERS);
    expect(p.has('userId')).toBe(false);
  });
});


describe('MEMBER_ROLE_NAME_COLORS', () => {
  it('5개 role 모두 정의되어 있다', () => {
    expect(Object.keys(MEMBER_ROLE_NAME_COLORS).sort()).toEqual([
      'ASSISTANT',
      'INSTRUCTOR',
      'MANAGER',
      'MENTOR',
      'STUDENT',
    ]);
  });

  it('STUDENT는 zinc-300 (메시지 본문 ROLE_COLORS와 다른 톤)', () => {
    expect(MEMBER_ROLE_NAME_COLORS.STUDENT).toBe('text-hover-foreground');
  });

  it('역할별 액센트 색이 모두 disjoint', () => {
    const values = Object.values(MEMBER_ROLE_NAME_COLORS);
    expect(new Set(values).size).toBe(values.length);
  });
});

describe('getMemberRoleNameColorClass', () => {
  it('dimmed=true면 회색 톤(text-zinc-600)', () => {
    expect(getMemberRoleNameColorClass('INSTRUCTOR', { dimmed: true })).toBe('text-faint-foreground');
    expect(getMemberRoleNameColorClass(null, { dimmed: true })).toBe('text-faint-foreground');
  });

  it('알려진 role은 그 role의 색', () => {
    expect(getMemberRoleNameColorClass('INSTRUCTOR')).toBe('text-yellow-700 dark:text-yellow-400');
    expect(getMemberRoleNameColorClass('MENTOR')).toBe('text-green-700 dark:text-green-400');
  });

  it('null/undefined/빈 문자열은 STUDENT 톤(zinc-300)', () => {
    expect(getMemberRoleNameColorClass(null)).toBe('text-hover-foreground');
    expect(getMemberRoleNameColorClass(undefined)).toBe('text-hover-foreground');
    expect(getMemberRoleNameColorClass('')).toBe('text-hover-foreground');
  });

  it('알 수 없는 role도 STUDENT 톤으로 fallback', () => {
    expect(getMemberRoleNameColorClass('UNKNOWN')).toBe('text-hover-foreground');
  });

  it('dimmed가 role보다 우선', () => {
    expect(getMemberRoleNameColorClass('INSTRUCTOR', { dimmed: true })).toBe('text-faint-foreground');
  });
});

describe('clampMenuPosition', () => {
  it('viewport 내부 클릭은 입력 좌표 그대로 반환', () => {
    expect(
      clampMenuPosition({ x: 100, y: 100, viewportWidth: 1000, viewportHeight: 800 }),
    ).toEqual({ left: 100, top: 100 });
  });

  it('viewport 우측 끝 클릭은 menuWidth만큼 안쪽으로 clamp', () => {
    const r = clampMenuPosition({ x: 950, y: 100, viewportWidth: 1000, viewportHeight: 800 });
    expect(r.left).toBe(1000 - MEMBER_ACTION_MENU_WIDTH_PX);
  });

  it('viewport 하단 끝 클릭은 menuHeight만큼 위로 clamp', () => {
    const r = clampMenuPosition({ x: 100, y: 780, viewportWidth: 1000, viewportHeight: 800 });
    expect(r.top).toBe(800 - MEMBER_ACTION_MENU_HEIGHT_PX);
  });

  it('우하단 동시 clamp', () => {
    expect(
      clampMenuPosition({ x: 999, y: 799, viewportWidth: 1000, viewportHeight: 800 }),
    ).toEqual({ left: 1000 - MEMBER_ACTION_MENU_WIDTH_PX, top: 800 - MEMBER_ACTION_MENU_HEIGHT_PX });
  });

  it('menuWidth/menuHeight override 인자 사용 가능', () => {
    expect(
      clampMenuPosition({ x: 0, y: 0, viewportWidth: 100, viewportHeight: 100, menuWidth: 50, menuHeight: 30 }),
    ).toEqual({ left: 0, top: 0 });
    expect(
      clampMenuPosition({ x: 90, y: 90, viewportWidth: 100, viewportHeight: 100, menuWidth: 50, menuHeight: 30 }),
    ).toEqual({ left: 50, top: 70 });
  });

  it('default menuWidth는 MEMBER_ACTION_MENU_WIDTH_PX (180), menuHeight는 200', () => {
    expect(MEMBER_ACTION_MENU_WIDTH_PX).toBe(180);
    expect(MEMBER_ACTION_MENU_HEIGHT_PX).toBe(200);
  });
});

describe('groupMembersByRole', () => {
  it('빈 배열은 빈 객체', () => {
    expect(groupMembersByRole([])).toEqual({});
  });

  it('동일 role은 같은 키로 묶음', () => {
    const m = [
      { userId: 'a', role: 'INSTRUCTOR' },
      { userId: 'b', role: 'INSTRUCTOR' },
      { userId: 'c', role: 'STUDENT' },
    ];
    const r = groupMembersByRole(m);
    expect(r['INSTRUCTOR']).toHaveLength(2);
    expect(r['STUDENT']).toHaveLength(1);
  });

  it('role이 빈 문자열이면 STUDENT 키로 fallback', () => {
    const m = [{ userId: 'x', role: '' }];
    const r = groupMembersByRole(m);
    expect(r['STUDENT']).toHaveLength(1);
    expect(r['']).toBeUndefined();
  });

  it('순서 보존 (안정적)', () => {
    const m = [
      { userId: '1', role: 'INSTRUCTOR' },
      { userId: '2', role: 'INSTRUCTOR' },
      { userId: '3', role: 'INSTRUCTOR' },
    ];
    expect(groupMembersByRole(m)['INSTRUCTOR']!.map((x) => x.userId)).toEqual(['1', '2', '3']);
  });
});

describe('sortRoleKeysByOrder', () => {
  const order: Record<string, number> = {
    INSTRUCTOR: 0,
    ASSISTANT: 1,
    MANAGER: 2,
    MENTOR: 3,
    STUDENT: 4,
  };

  it('order대로 정렬', () => {
    expect(sortRoleKeysByOrder(['STUDENT', 'INSTRUCTOR', 'MENTOR'], order)).toEqual([
      'INSTRUCTOR',
      'MENTOR',
      'STUDENT',
    ]);
  });

  it('알 수 없는 키는 9 처리되어 끝으로', () => {
    expect(sortRoleKeysByOrder(['UNKNOWN', 'INSTRUCTOR'], order)).toEqual(['INSTRUCTOR', 'UNKNOWN']);
  });

  it('빈 배열 → 빈 배열', () => {
    expect(sortRoleKeysByOrder([], order)).toEqual([]);
  });

  it('원본 배열을 mutate하지 않는다', () => {
    const input = ['STUDENT', 'INSTRUCTOR'];
    sortRoleKeysByOrder(input, order);
    expect(input).toEqual(['STUDENT', 'INSTRUCTOR']);
  });
});

describe('partitionMembersByOnline', () => {
  it('offline 상태만 offline에, 그 외는 online에', () => {
    const members = [
      { userId: 'a' },
      { userId: 'b' },
      { userId: 'c' },
      { userId: 'd' },
    ];
    const status: Record<string, string> = { a: 'online', b: 'offline', c: 'away', d: 'offline' };
    const r = partitionMembersByOnline(members, (id) => status[id] ?? 'offline');
    expect(r.online.map((m) => m.userId)).toEqual(['a', 'c']);
    expect(r.offline.map((m) => m.userId)).toEqual(['b', 'd']);
  });

  it('빈 입력', () => {
    expect(partitionMembersByOnline([], () => 'online')).toEqual({ online: [], offline: [] });
  });

  it('전부 offline', () => {
    const r = partitionMembersByOnline([{ userId: 'a' }, { userId: 'b' }], () => 'offline');
    expect(r.online).toHaveLength(0);
    expect(r.offline).toHaveLength(2);
  });

  it('전부 online', () => {
    const r = partitionMembersByOnline([{ userId: 'a' }, { userId: 'b' }], () => 'online');
    expect(r.online).toHaveLength(2);
    expect(r.offline).toHaveLength(0);
  });

  it('순서 보존', () => {
    const members = [{ userId: '1' }, { userId: '2' }, { userId: '3' }];
    const status: Record<string, string> = { '1': 'online', '2': 'offline', '3': 'online' };
    const r = partitionMembersByOnline(members, (id) => status[id]!);
    expect(r.online.map((m) => m.userId)).toEqual(['1', '3']);
  });

  it('away/busy/dnd 등 모든 non-offline 상태는 online으로', () => {
    const r = partitionMembersByOnline(
      [{ userId: 'a' }, { userId: 'b' }, { userId: 'c' }],
      (id) => ({ a: 'away', b: 'busy', c: 'dnd' })[id]!,
    );
    expect(r.online).toHaveLength(3);
    expect(r.offline).toHaveLength(0);
  });
});

describe('isLikelyCode', () => {
  it('들여쓰기 있는 여러 줄 → 코드', () => {
    expect(isLikelyCode('function f() {\n  return 1;\n}')).toBe(true);
  });
  it('코드 토큰 있는 여러 줄 → 코드', () => {
    expect(isLikelyCode('const a = 1;\nconst b = 2;')).toBe(true);
  });
  it('일반 다단락 산문 → 코드 아님', () => {
    expect(isLikelyCode('안녕하세요 여러분\n오늘 공지드립니다\n참고 바랍니다')).toBe(false);
  });
  it('한 줄 → 코드 아님(여러 줄만 대상)', () => {
    expect(isLikelyCode('const a = 1;')).toBe(false);
  });
  // 오탐 방지: 세미콜론·단독 키워드 포함 산문은 코드 아님
  it('세미콜론 있는 한글 산문 → 코드 아님', () => {
    expect(isLikelyCode('안녕하세요;\n반갑습니다')).toBe(false);
  });
  it('"return" 단어 있는 영어 산문 → 코드 아님', () => {
    expect(isLikelyCode('Please return the item\nby tomorrow')).toBe(false);
  });
  it('"class" 단어 있는 영어 산문 → 코드 아님', () => {
    expect(isLikelyCode('Our class is great\nsee you there')).toBe(false);
  });
  it('화살표/선언+대입/태그 → 코드', () => {
    expect(isLikelyCode('const f = () => 1;\nf();')).toBe(true);
    expect(isLikelyCode('<div>\n  hi\n</div>')).toBe(true);
  });
});

describe('mergeSearchResults', () => {
  const r = (id: string): SearchResult => ({
    id, channelId: 'c1', channelName: 'general', userId: 'u1', userName: '홍길동',
    userAvatar: null, channelType: 'PUBLIC', classId: 'cls-1',
    content: 'hi', createdAt: '2026-05-28T00:00:00.000Z', threadId: null,
  });

  it('빈 prev에 next 추가', () => {
    expect(mergeSearchResults([], [r('a'), r('b')]).map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('중복 id 제거하고 순서 보존', () => {
    const merged = mergeSearchResults([r('a'), r('b')], [r('b'), r('c')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('완전 중복이면 변화 없음', () => {
    const merged = mergeSearchResults([r('a'), r('b')], [r('a'), r('b')]);
    expect(merged.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('buildSearchQueryParams opts', () => {
  const filters = { channel: '', from: '', to: '', hasAttachments: false, userId: '' };

  it('opts 없으면 limit/offset 미포함 (기존 동작)', () => {
    const p = buildSearchQueryParams('hello', filters);
    expect(p.get('q')).toBe('hello');
    expect(p.has('limit')).toBe(false);
    expect(p.has('offset')).toBe(false);
  });

  it('limit/offset 반영', () => {
    const p = buildSearchQueryParams('hello', filters, { limit: 30, offset: 60 });
    expect(p.get('limit')).toBe('30');
    expect(p.get('offset')).toBe('60');
  });

  it('offset 0이면 offset 미포함', () => {
    const p = buildSearchQueryParams('hello', filters, { limit: 30, offset: 0 });
    expect(p.get('limit')).toBe('30');
    expect(p.has('offset')).toBe(false);
  });

  it('classId 있으면 classId 포함 (클래스 스코프 검색)', () => {
    const p = buildSearchQueryParams('hello', filters, { classId: 'classA' });
    expect(p.get('classId')).toBe('classA');
  });

  it('classId 없거나 null이면 classId 미포함 (글로벌 검색)', () => {
    expect(buildSearchQueryParams('hello', filters).has('classId')).toBe(false);
    expect(buildSearchQueryParams('hello', filters, { classId: null }).has('classId')).toBe(false);
  });
});

describe('dmPartnerId', () => {
  it('내가 앞쪽이면 뒤쪽 반환', () => {
    expect(dmPartnerId('dm:me:other', 'me')).toBe('other');
  });
  it('내가 뒤쪽이면 앞쪽 반환', () => {
    expect(dmPartnerId('dm:other:me', 'me')).toBe('other');
  });
  it('내 id가 없으면 null', () => {
    expect(dmPartnerId('dm:a:b', 'me')).toBeNull();
  });
  it('dm 형식이 아니면 null', () => {
    expect(dmPartnerId('general', 'me')).toBeNull();
    expect(dmPartnerId('dm:a', 'me')).toBeNull();
  });
});

describe('formatSearchResultDateTime', () => {
  it('날짜+시:분 포함, 초는 미포함', () => {
    const s = formatSearchResultDateTime('2026-05-27T13:31:05.000Z');
    expect(s).toContain('2026');
    expect(s).toMatch(/\d{1,2}:\d{2}/);        // 시:분 존재
    expect(s).not.toMatch(/\d{1,2}:\d{2}:\d{2}/); // 초 없음
  });
});

describe('collectMentionUserIds', () => {
  it('mention 노드의 attrs.id를 수집', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '안녕 ' },
            { type: 'mention', attrs: { id: 'u1', label: '김민수' } },
            { type: 'text', text: ' 그리고 ' },
            { type: 'mention', attrs: { id: 'u2', label: '이서연' } },
          ],
        },
      ],
    };
    expect(collectMentionUserIds(doc)).toEqual(['u1', 'u2']);
  });

  it('중복 id는 1번만, 순서 보존', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'u1', label: 'A' } }] },
        { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'u1', label: 'A' } }] },
        { type: 'paragraph', content: [{ type: 'mention', attrs: { id: 'u2', label: 'B' } }] },
      ],
    };
    expect(collectMentionUserIds(doc)).toEqual(['u1', 'u2']);
  });

  it('groupMention 노드는 제외', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'groupMention', attrs: { id: 'g1', label: 'team-leads' } },
            { type: 'mention', attrs: { id: 'u1', label: '김민수' } },
          ],
        },
      ],
    };
    expect(collectMentionUserIds(doc)).toEqual(['u1']);
  });

  it('id 없는/비문자열 mention은 무시', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [
          { type: 'mention', attrs: { label: '이름만' } },
          { type: 'mention', attrs: { id: 123, label: 'num' } },
          { type: 'mention', attrs: { id: '', label: 'empty' } },
          { type: 'mention', attrs: { id: 'u9', label: 'ok' } },
        ] },
      ],
    };
    expect(collectMentionUserIds(doc)).toEqual(['u9']);
  });

  it('null/빈 문서 → 빈 배열', () => {
    expect(collectMentionUserIds(null)).toEqual([]);
    expect(collectMentionUserIds(undefined)).toEqual([]);
    expect(collectMentionUserIds({ type: 'doc' })).toEqual([]);
  });
});

describe('scrollDedupeKey', () => {
  it('같은 id·nonce면 같은 키', () => {
    expect(scrollDedupeKey('m1', 0)).toBe(scrollDedupeKey('m1', 0));
  });

  it('nonce가 다르면 키가 달라짐(같은 메시지 재스크롤 허용)', () => {
    expect(scrollDedupeKey('m1', 1)).not.toBe(scrollDedupeKey('m1', 0));
  });

  it('id가 다르면 키가 달라짐', () => {
    expect(scrollDedupeKey('m1', 0)).not.toBe(scrollDedupeKey('m2', 0));
  });
});

describe('isFileDrag', () => {
  it('Files 타입 포함 시 true (파일 드래그)', () => {
    expect(isFileDrag(['Files'])).toBe(true);
    expect(isFileDrag(['text/plain', 'Files'])).toBe(true);
  });

  it('Files 없으면 false (텍스트·요소 드래그)', () => {
    expect(isFileDrag(['text/plain'])).toBe(false);
    expect(isFileDrag([])).toBe(false);
  });

  it('null/undefined 안전', () => {
    expect(isFileDrag(null)).toBe(false);
    expect(isFileDrag(undefined)).toBe(false);
  });

  it('DOMStringList류(ArrayLike)도 처리', () => {
    const domStringListLike = { 0: 'Files', length: 1 } as unknown as ArrayLike<string>;
    expect(isFileDrag(domStringListLike)).toBe(true);
  });
});

describe('isNewMessageAppend', () => {
  it('length 증가 + 점프 아님 → true (실제 새 메시지)', () => {
    expect(isNewMessageAppend(1, false)).toBe(true);
    expect(isNewMessageAppend(5, false)).toBe(true);
  });

  it('점프 진행 중엔 length 증가여도 false (컨텍스트 윈도우 스왑이라 자동 하단 스크롤 금지)', () => {
    expect(isNewMessageAppend(1, true)).toBe(false);
    expect(isNewMessageAppend(25, true)).toBe(false);
  });

  it('length 증가 아니면 false (점프 여부 무관)', () => {
    expect(isNewMessageAppend(0, false)).toBe(false);
    expect(isNewMessageAppend(-3, false)).toBe(false);
    expect(isNewMessageAppend(0, true)).toBe(false);
  });
});

describe('contentMentionsCurrentUser', () => {
  it('@user (mention:내id) 포함 → true', () => {
    expect(contentMentionsCurrentUser('안녕 [@홍길동](mention:u-1) 님', 'u-1')).toBe(true);
  });
  it('다른 사람 멘션만 있으면 false', () => {
    expect(contentMentionsCurrentUser('[@철수](mention:u-2) 안녕', 'u-1')).toBe(false);
  });
  it('@all(mentionsEveryone)이면 true', () => {
    expect(contentMentionsCurrentUser('@all 모두 보세요', 'u-1')).toBe(true);
  });
  it('멘션 없으면 false', () => {
    expect(contentMentionsCurrentUser('그냥 메시지', 'u-1')).toBe(false);
  });
  it('currentUserId 없으면 false', () => {
    expect(contentMentionsCurrentUser('[@홍길동](mention:u-1)', null)).toBe(false);
    expect(contentMentionsCurrentUser('[@홍길동](mention:u-1)', undefined)).toBe(false);
  });
  it('빈 본문 false', () => {
    expect(contentMentionsCurrentUser('', 'u-1')).toBe(false);
  });
});

describe('getMessageItemContainerClassName — mentionsMe', () => {
  const base = { isGroupStart: false, hasAttachments: false, isOptimistic: false, isFailed: false, isHighlighted: false };
  it('mentionsMe면 주황 좌측 보더 + 틴트', () => {
    const cls = getMessageItemContainerClassName({ ...base, mentionsMe: true });
    expect(cls).toContain('border-orange-500');
    expect(cls).toContain('bg-orange-500/10');
  });
  it('mentionsMe 아니면 주황 강조 없음', () => {
    expect(getMessageItemContainerClassName({ ...base, mentionsMe: false })).not.toContain('border-orange-500');
  });
  it('실패(빨강)가 멘션(주황)보다 우선', () => {
    const cls = getMessageItemContainerClassName({ ...base, isFailed: true, mentionsMe: true });
    expect(cls).toContain('border-red-500/50');
    expect(cls).not.toContain('border-orange-500');
  });
});

describe('contentMentionsCurrentUser — 그룹 멘션(@@)', () => {
  it('내가 속한 그룹(@@slug)이 멘션되면 true', () => {
    expect(contentMentionsCurrentUser('@@team-leads 회의합시다', 'u-1', ['team-leads'])).toBe(true);
  });
  it('내가 안 속한 그룹이면 false', () => {
    expect(contentMentionsCurrentUser('@@other-team 공지', 'u-1', ['team-leads'])).toBe(false);
  });
  it('myGroupSlugs 없으면(미로드) 그룹 멘션 무시', () => {
    expect(contentMentionsCurrentUser('@@team-leads 공지', 'u-1', [])).toBe(false);
    expect(contentMentionsCurrentUser('@@team-leads 공지', 'u-1')).toBe(false);
  });
  it('@user/@all은 그룹 인자와 무관하게 그대로 동작', () => {
    expect(contentMentionsCurrentUser('[@나](mention:u-1)', 'u-1', [])).toBe(true);
    expect(contentMentionsCurrentUser('@all', 'u-1', [])).toBe(true);
  });
});

describe('contentMentionsCurrentUser — 그룹 id 임베드([@@이름](group:id))', () => {
  it('내가 속한 그룹(group:id)이 멘션되면 true', () => {
    expect(contentMentionsCurrentUser('[@@1조](group:g-1) 회의합시다', 'u-1', [], ['g-1'])).toBe(true);
  });
  it('내가 안 속한 그룹 id면 false', () => {
    expect(contentMentionsCurrentUser('[@@2조](group:g-2) 공지', 'u-1', [], ['g-1'])).toBe(false);
  });
  it('myGroupIds 없으면(미로드) id 임베드 그룹 멘션 무시', () => {
    expect(contentMentionsCurrentUser('[@@1조](group:g-1) 공지', 'u-1', [])).toBe(false);
    expect(contentMentionsCurrentUser('[@@1조](group:g-1) 공지', 'u-1')).toBe(false);
  });
  it('레거시 slug + 신규 id 동시 — 둘 중 하나라도 매칭이면 true', () => {
    // slug만 매칭
    expect(contentMentionsCurrentUser('@@team-a', 'u-1', ['team-a'], [])).toBe(true);
    // id만 매칭
    expect(contentMentionsCurrentUser('[@@조](group:g-9)', 'u-1', [], ['g-9'])).toBe(true);
  });
});

describe('contentMentionsCurrentUser — 오탐 방지(서버 추출기 정합)', () => {
  it('리터럴 (mention:id) 텍스트(앞에 ] 없음)는 강조 안 함 — 뱃지와 정합', () => {
    expect(contentMentionsCurrentUser('내 토큰은 (mention:u-1) 입니다', 'u-1')).toBe(false);
  });
  it('실제 멘션 [@name](mention:id)는 강조', () => {
    expect(contentMentionsCurrentUser('[@나](mention:u-1) 안녕', 'u-1')).toBe(true);
  });
});

describe('parseMemberSortMode', () => {
  it("'enrolled'만 enrolled, 그 외/null은 기본 name(이름순)", () => {
    expect(parseMemberSortMode('enrolled')).toBe('enrolled');
    expect(parseMemberSortMode('name')).toBe('name');
    expect(parseMemberSortMode(null)).toBe('name');
    expect(parseMemberSortMode(undefined)).toBe('name');
    expect(parseMemberSortMode('garbage')).toBe('name');
  });
});

describe('sortMembersBy', () => {
  const members = [{ name: '다현' }, { name: '가영' }, { name: '나라' }];

  it("'name' — 한글 가나다(ko) 정렬", () => {
    expect(sortMembersBy(members, 'name').map((m) => m.name)).toEqual(['가영', '나라', '다현']);
  });
  it("'enrolled' — 입력(가입) 순서 보존", () => {
    expect(sortMembersBy(members, 'enrolled').map((m) => m.name)).toEqual(['다현', '가영', '나라']);
  });
  it('입력 배열을 mutate하지 않음', () => {
    const input = [{ name: '나' }, { name: '가' }];
    const before = [...input];
    sortMembersBy(input, 'name');
    expect(input).toEqual(before);
  });
  it('빈 배열', () => {
    expect(sortMembersBy([], 'name')).toEqual([]);
  });
});

describe('resolveSearchResultNavigation — 검색 결과 점프 결정', () => {
  it('최상위 메시지: 본 채팅 점프만(thread 없음)', () => {
    const r = resolveSearchResultNavigation({ channelId: 'c1', messageId: 'm1', isDesktop: true });
    expect(r).toEqual({ target: { channelId: 'c1', messageId: 'm1' } });
  });

  it('스레드 답글·데스크톱: 스레드 패널 + 본 채팅을 루트(부모)로 점프', () => {
    const r = resolveSearchResultNavigation({ channelId: 'c1', messageId: 'reply1', parentMessageId: 'root1', isDesktop: true });
    expect(r.thread).toEqual({ channelId: 'c1', parentMessageId: 'root1', replyId: 'reply1' });
    // 본 채팅 점프 대상은 답글이 아니라 루트(부모)
    expect(r.target).toEqual({ channelId: 'c1', messageId: 'root1' });
  });

  it('스레드 답글·모바일: 스레드 풀스크린만(본 채팅 점프 없음)', () => {
    const r = resolveSearchResultNavigation({ channelId: 'c1', messageId: 'reply1', parentMessageId: 'root1', isDesktop: false });
    expect(r.thread).toEqual({ channelId: 'c1', parentMessageId: 'root1', replyId: 'reply1' });
    expect(r.target).toBeUndefined();
  });
});
