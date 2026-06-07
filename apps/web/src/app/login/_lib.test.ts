import { describe, expect, it } from 'vitest';
import {
  BRANDING_HEADER_CLASSNAME,
  BRAND_TAGLINE_CLASSNAME,
  BRAND_TITLE_CLASSNAME,
  CARD_OUTER_WRAPPER_CLASSNAME,
  EMPTY_INPUT_ERROR,
  ERROR_ALERT_CLASSNAME,
  ERROR_ALERT_PROPS,
  FORM_CLASSNAME,
  INPUT_CLASSNAME,
  INVALID_CREDENTIAL_ERROR,
  LABEL_CLASSNAME,
  LOGIN_API_ENDPOINT,
  LOGIN_CARD_CLASSNAME,
  LOGIN_ERROR_ID,
  LOGIN_REDIRECT_PATH,
  LOGO_BADGE_CLASSNAME,
  LOGO_EMOJI_CLASSNAME,
  PAGE_CONTAINER_CLASSNAME,
  buildLoginRequestInit,
  getInputAriaProps,
  getSubmitAriaProps,
  parseLoginErrorMessage,
  resolveSafeCallbackUrl,
  validateLoginInput,
} from './_lib';

describe('resolveSafeCallbackUrl', () => {
  it('returns the path for a safe same-origin relative URL', () => {
    expect(resolveSafeCallbackUrl('/c/cls-1/chat/ch-2')).toBe('/c/cls-1/chat/ch-2');
    expect(resolveSafeCallbackUrl('/admin/recordings?x=1')).toBe('/admin/recordings?x=1');
  });

  it('falls back to "/c" (app entry) for empty/null', () => {
    expect(resolveSafeCallbackUrl(null)).toBe('/c');
    expect(resolveSafeCallbackUrl(undefined)).toBe('/c');
    expect(resolveSafeCallbackUrl('')).toBe('/c');
  });

  it('rejects open-redirect vectors (absolute, protocol-relative, backslash)', () => {
    expect(resolveSafeCallbackUrl('https://evil.com')).toBe('/c');
    expect(resolveSafeCallbackUrl('//evil.com')).toBe('/c');
    expect(resolveSafeCallbackUrl('/\\evil.com')).toBe('/c');
    expect(resolveSafeCallbackUrl('javascript:alert(1)')).toBe('/c');
  });

  it('rejects /login self-reference to avoid redirect loops', () => {
    expect(resolveSafeCallbackUrl('/login')).toBe('/c');
    expect(resolveSafeCallbackUrl('/login?callbackUrl=/x')).toBe('/c');
    expect(resolveSafeCallbackUrl('/login/')).toBe('/c');
  });
});

describe('validateLoginInput', () => {
  it('returns empty-input error when both fields blank', () => {
    expect(validateLoginInput('', '')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when email is whitespace', () => {
    expect(validateLoginInput('   ', 'password')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when password is whitespace', () => {
    expect(validateLoginInput('user@example.com', '\t\n')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns null when both fields have content', () => {
    expect(validateLoginInput('user@example.com', 'pw')).toBeNull();
  });
});

describe('parseLoginErrorMessage', () => {
  it('returns the server-provided message when present', () => {
    expect(parseLoginErrorMessage({ error: { message: '계정이 잠겼습니다' } })).toBe('계정이 잠겼습니다');
  });

  it('falls back to default credential error for null/undefined', () => {
    expect(parseLoginErrorMessage(null)).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage(undefined)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error key is missing', () => {
    expect(parseLoginErrorMessage({})).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error.message is missing or non-string', () => {
    expect(parseLoginErrorMessage({ error: {} })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage({ error: { message: 123 } })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage({ error: { message: '' } })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error is a string (not an object)', () => {
    expect(parseLoginErrorMessage({ error: 'oops' })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when input is a string or number', () => {
    expect(parseLoginErrorMessage('not json')).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseLoginErrorMessage(42)).toBe(INVALID_CREDENTIAL_ERROR);
  });
});

describe('endpoint constants', () => {
  it('LOGIN_API_ENDPOINT points at /api/login', () => {
    expect(LOGIN_API_ENDPOINT).toBe('/api/login');
  });

  it('LOGIN_REDIRECT_PATH points at app entry /c', () => {
    expect(LOGIN_REDIRECT_PATH).toBe('/c');
  });
});

describe('buildLoginRequestInit', () => {
  it('uses POST method', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    expect(init.method).toBe('POST');
  });

  it('sets Content-Type to application/json', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('serializes email/password into JSON body', () => {
    const init = buildLoginRequestInit('alice@example.com', 'hunter2');
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'alice@example.com',
      password: 'hunter2',
    });
  });

  it('preserves unicode in email/password without mangling', () => {
    const init = buildLoginRequestInit('재헌@likelion.org', '비밀번호🔥');
    expect(JSON.parse(init.body as string)).toEqual({
      email: '재헌@likelion.org',
      password: '비밀번호🔥',
    });
  });

  it('escapes embedded double-quotes safely (valid JSON)', () => {
    const init = buildLoginRequestInit('a"b@example.com', 'p"w');
    const body = init.body as string;
    expect(() => JSON.parse(body)).not.toThrow();
    expect(JSON.parse(body)).toEqual({ email: 'a"b@example.com', password: 'p"w' });
  });

  it('handles empty strings (caller should validate first, but builder is total)', () => {
    const init = buildLoginRequestInit('', '');
    expect(JSON.parse(init.body as string)).toEqual({ email: '', password: '' });
  });

  it('returns a fresh object each call (no shared mutable state)', () => {
    const a = buildLoginRequestInit('a@b.com', 'pw1');
    const b = buildLoginRequestInit('a@b.com', 'pw2');
    expect(a).not.toBe(b);
    expect(a.headers).not.toBe(b.headers);
  });

  it('does not include extra fields in body beyond email/password', () => {
    const init = buildLoginRequestInit('a@b.com', 'pw');
    const parsed = JSON.parse(init.body as string);
    expect(Object.keys(parsed).sort()).toEqual(['email', 'password']);
  });
});

describe('getInputAriaProps', () => {
  it('marks input invalid and links describedby when hasError=true', () => {
    expect(getInputAriaProps(true)).toEqual({
      'aria-invalid': true,
      'aria-describedby': LOGIN_ERROR_ID,
    });
  });

  it('clears invalid state and omits describedby when hasError=false', () => {
    const props = getInputAriaProps(false);
    expect(props['aria-invalid']).toBe(false);
    expect(props['aria-describedby']).toBeUndefined();
  });

  it('describedby target equals the alert region id (linkage invariant)', () => {
    expect(getInputAriaProps(true)['aria-describedby']).toBe(ERROR_ALERT_PROPS.id);
  });
});

describe('ERROR_ALERT_PROPS', () => {
  it('uses role=alert so screen readers announce the error immediately', () => {
    expect(ERROR_ALERT_PROPS.role).toBe('alert');
  });

  it('id matches LOGIN_ERROR_ID so input aria-describedby resolves', () => {
    expect(ERROR_ALERT_PROPS.id).toBe(LOGIN_ERROR_ID);
  });

  it('exports a stable shape (no extra keys) — protects against accidental drift', () => {
    expect(Object.keys(ERROR_ALERT_PROPS).sort()).toEqual(['id', 'role']);
  });
});

describe('getSubmitAriaProps', () => {
  it('signals busy + disabled to assistive tech during loading', () => {
    expect(getSubmitAriaProps(true)).toEqual({
      'aria-busy': true,
      'aria-disabled': true,
    });
  });

  it('returns idle state when not loading', () => {
    expect(getSubmitAriaProps(false)).toEqual({
      'aria-busy': false,
      'aria-disabled': false,
    });
  });

  it('returns a fresh object each call (no shared mutable state)', () => {
    const a = getSubmitAriaProps(true);
    const b = getSubmitAriaProps(true);
    expect(a).not.toBe(b);
  });
});

describe('INPUT_CLASSNAME / LABEL_CLASSNAME', () => {
  it('INPUT_CLASSNAME is a non-empty string (centralized input style)', () => {
    expect(typeof INPUT_CLASSNAME).toBe('string');
    expect(INPUT_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('INPUT_CLASSNAME contains the focus-ring tokens that drive keyboard a11y feedback', () => {
    // 키보드 사용자가 focus를 시각적으로 인지하려면 focus:ring/border 토큰이
    // 반드시 포함되어야 한다 — 회귀로 누락되면 a11y 손실이므로 이 invariant를 잠근다.
    expect(INPUT_CLASSNAME).toMatch(/focus:ring/);
    expect(INPUT_CLASSNAME).toMatch(/focus:border-orange/);
  });

  it('LABEL_CLASSNAME is a non-empty string (centralized label style)', () => {
    expect(typeof LABEL_CLASSNAME).toBe('string');
    expect(LABEL_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('LABEL_CLASSNAME marks the label as block + uppercase (visual contract)', () => {
    // page.tsx의 두 라벨이 동일 typography를 갖는다는 시각 계약을 invariant로 잠근다.
    expect(LABEL_CLASSNAME).toMatch(/\bblock\b/);
    expect(LABEL_CLASSNAME).toMatch(/\buppercase\b/);
  });
});

describe('ERROR_ALERT_CLASSNAME', () => {
  it('is a non-empty string (centralized error-alert style)', () => {
    expect(typeof ERROR_ALERT_CLASSNAME).toBe('string');
    expect(ERROR_ALERT_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('carries the danger color tokens (red bg + red foreground)', () => {
    // 위험 상태 시각 신호 — 회귀로 색상이 사라지면 사용자가 에러를 알아채기 어려워진다.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/bg-red-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/text-red-/);
  });

  it('uses flex layout so icon + message align horizontally', () => {
    // 아이콘과 메시지가 같은 baseline에 정렬되도록 flex+items-center가 invariant.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/\bflex\b/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/items-center/);
  });

  it('is rounded with padding so it reads as a discrete alert region', () => {
    // 그저 빨간 텍스트가 아니라 알림 박스로 시각 분리 — rounded + padding 토큰이 그 계약.
    expect(ERROR_ALERT_CLASSNAME).toMatch(/rounded-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/px-/);
    expect(ERROR_ALERT_CLASSNAME).toMatch(/py-/);
  });
});

describe('PAGE_CONTAINER_CLASSNAME', () => {
  it('is a non-empty string (centralized page-container style)', () => {
    expect(typeof PAGE_CONTAINER_CLASSNAME).toBe('string');
    expect(PAGE_CONTAINER_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('fills the viewport vertically (min-h-screen) — login card should be reachable without scroll', () => {
    // 로그인 페이지는 진입 즉시 카드가 보여야 하므로 min-h-screen invariant.
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/min-h-screen/);
  });

  it('centers content both axes via flex + items-center + justify-center', () => {
    // 카드를 정중앙 배치하는 시각 계약 — 회귀로 정렬이 깨지면 즉시 눈에 띈다.
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/\bflex\b/);
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/items-center/);
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/justify-center/);
  });

  it('locks the page background token — brand surface contract', () => {
    // 페이지 surface가 카드와 분리되도록 잠근다. (테마 토큰화: bg-[#1e1f22] → bg-code-bg, 다크값 동일)
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/bg-code-bg/);
  });

  it('reserves horizontal padding so card never touches viewport edge on narrow screens', () => {
    // 좁은 뷰포트에서도 카드가 가장자리 붙지 않도록 px- 토큰이 invariant.
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/\bpx-/);
  });
});

describe('LOGIN_CARD_CLASSNAME', () => {
  it('is a non-empty string (centralized login-card style)', () => {
    expect(typeof LOGIN_CARD_CLASSNAME).toBe('string');
    expect(LOGIN_CARD_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('is rounded with padding so it reads as a discrete card surface', () => {
    // 카드는 단순 영역이 아니라 elevated surface로 보여야 한다 — rounded + padding 토큰이 invariant.
    expect(LOGIN_CARD_CLASSNAME).toMatch(/rounded-/);
    expect(LOGIN_CARD_CLASSNAME).toMatch(/\bp-/);
  });

  it('carries raised card surface distinct from page bg (layer contract)', () => {
    // 카드와 페이지 배경이 시각 계층(layer)을 만든다 — 같은 토큰이 되면 카드 경계 사라진다.
    // 카드=surface-raised(가장 밝은 표면), 페이지=code-bg → 라이트/다크 모두 대비 유지.
    expect(LOGIN_CARD_CLASSNAME).toMatch(/bg-surface-panel/);
    expect(LOGIN_CARD_CLASSNAME).not.toMatch(/bg-code-bg\b/);
  });

  it('has a border + shadow combination — card lift contract', () => {
    // border만 있으면 평면이고 shadow만 있으면 경계 모호. 둘 다 있어야 카드 lift 효과.
    expect(LOGIN_CARD_CLASSNAME).toMatch(/\bborder\b/);
    expect(LOGIN_CARD_CLASSNAME).toMatch(/shadow-/);
  });
});

describe('BRANDING_HEADER_CLASSNAME', () => {
  it('is a non-empty string (centralized branding-header style)', () => {
    expect(typeof BRANDING_HEADER_CLASSNAME).toBe('string');
    expect(BRANDING_HEADER_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('reserves bottom margin to separate brand block from card (mb-8)', () => {
    // 카드와 브랜딩 사이 시각 호흡 — 회귀로 사라지면 두 영역이 붙어 위계가 무너진다.
    expect(BRANDING_HEADER_CLASSNAME).toMatch(/\bmb-8\b/);
  });

  it('centers all child text horizontally (text-center)', () => {
    // 로고/제목/태그라인이 모두 가운데 정렬되어야 브랜드 시각 정체성이 유지된다.
    expect(BRANDING_HEADER_CLASSNAME).toMatch(/text-center/);
  });
});

describe('LOGO_BADGE_CLASSNAME', () => {
  it('is a non-empty string (centralized logo-badge style)', () => {
    expect(typeof LOGO_BADGE_CLASSNAME).toBe('string');
    expect(LOGO_BADGE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('locks the orange brand gradient (from-orange-500 to-orange-700)', () => {
    // 브랜드 컬러 — 회귀로 다른 색이 되면 시각 정체성 손실.
    expect(LOGO_BADGE_CLASSNAME).toMatch(/bg-gradient-to-br/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/from-orange-500/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/to-orange-700/);
  });

  it('is a 16x16 rounded square (h-16 w-16 rounded-2xl)', () => {
    // 형태 contract — 다른 크기가 되면 카드 위 균형이 깨진다.
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bh-16\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bw-16\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/rounded-2xl/);
  });

  it('centers the emoji child via flex + items-center + justify-center', () => {
    // 안의 emoji가 정중앙에 떠야 한다 — flex 정렬이 invariant.
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bflex\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/items-center/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/justify-center/);
  });

  it('carries glow shadow that matches the orange brand (shadow-orange-600)', () => {
    // 단순 shadow가 아닌 brand-tinted glow — 카드 위에서 발광 효과를 만든다.
    expect(LOGO_BADGE_CLASSNAME).toMatch(/shadow-lg/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/shadow-orange-600/);
  });

  it('is horizontally centered within its parent (mx-auto)', () => {
    // 부모 div text-center로는 inline 요소만 중앙 — 박스 자체는 mx-auto가 필요.
    expect(LOGO_BADGE_CLASSNAME).toMatch(/mx-auto/);
  });
});

describe('BRAND_TITLE_CLASSNAME', () => {
  it('is a non-empty string (centralized brand-title style)', () => {
    expect(typeof BRAND_TITLE_CLASSNAME).toBe('string');
    expect(BRAND_TITLE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses 2xl bold typography — top of visual hierarchy', () => {
    // h1이 페이지 시각 위계의 최상단이어야 한다는 invariant.
    expect(BRAND_TITLE_CLASSNAME).toMatch(/text-2xl/);
    expect(BRAND_TITLE_CLASSNAME).toMatch(/font-bold/);
  });

  it('uses tight tracking so display-size text reads compact', () => {
    // tracking-tight는 큰 글자에서 자간을 줄여 brand wordmark 느낌을 만든다.
    expect(BRAND_TITLE_CLASSNAME).toMatch(/tracking-tight/);
  });

  it('locks strong foreground for max contrast on page bg', () => {
    // 가독성 최상단 — 회귀로 회색이 되면 contrast가 떨어진다. (테마 토큰화: text-white → text-foreground-strong)
    expect(BRAND_TITLE_CLASSNAME).toMatch(/text-foreground-strong/);
  });
});

describe('BRAND_TAGLINE_CLASSNAME', () => {
  it('is a non-empty string (centralized brand-tagline style)', () => {
    expect(typeof BRAND_TAGLINE_CLASSNAME).toBe('string');
    expect(BRAND_TAGLINE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses small typography (text-sm) — secondary level under h1', () => {
    // 제목과 시각 대조 — 같은 크기면 위계가 무너진다.
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/text-sm/);
  });

  it('reserves small top margin so it sits just under h1 (mt-1.5)', () => {
    // 제목과 태그라인 간격 — 너무 멀면 별개로 보이고 너무 가까우면 붙는다.
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/mt-1\.5/);
  });

  it('uses muted subtle-foreground — subordinate to brand title', () => {
    // 강조 제목과 대조해 시각 위계를 만드는 회색 — 회귀로 강조색이 되면 위계 무너진다. (테마 토큰화: text-zinc-500 → text-subtle-foreground)
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/text-subtle-foreground/);
    expect(BRAND_TAGLINE_CLASSNAME).not.toMatch(/text-foreground-strong/);
  });
});

describe('FORM_CLASSNAME', () => {
  it('is a non-empty string (centralized form layout)', () => {
    expect(typeof FORM_CLASSNAME).toBe('string');
    expect(FORM_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('locks vertical spacing between form children at space-y-4', () => {
    // input group/error/submit 사이 균일 간격 — 회귀로 좁아지면 답답하고 넓어지면 카드가 길어진다.
    expect(FORM_CLASSNAME).toMatch(/space-y-4/);
  });
});

describe('CARD_OUTER_WRAPPER_CLASSNAME', () => {
  it('is a non-empty string (centralized card outer wrapper style)', () => {
    expect(typeof CARD_OUTER_WRAPPER_CLASSNAME).toBe('string');
    expect(CARD_OUTER_WRAPPER_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses w-full so wrapper grows to fill its parent column', () => {
    // 페이지 container가 px-4를 갖고 있으므로 wrapper는 그 안에서 가로폭을 다 써야 한다.
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/\bw-full\b/);
  });

  it('caps width at max-w-sm so card never gets wider than ~24rem on desktop', () => {
    // 데스크톱에서도 카드 폭이 무한정 넓어지지 않도록 max-w-sm contract를 잠근다.
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/max-w-sm/);
  });

  it('applies fade-in animation on mount (animate-fade-in)', () => {
    // 페이지 진입 시 부드럽게 등장하는 시각 contract — 회귀로 사라지면 거친 인상.
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/animate-fade-in/);
  });
});

describe('LOGO_EMOJI_CLASSNAME', () => {
  it('is a non-empty string (centralized logo emoji style)', () => {
    expect(typeof LOGO_EMOJI_CLASSNAME).toBe('string');
    expect(LOGO_EMOJI_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses text-3xl typography — emoji fills the badge without overflow', () => {
    // 16x16 박스(LOGO_BADGE) 안에 emoji가 균형 있게 보이려면 text-3xl이 contract.
    expect(LOGO_EMOJI_CLASSNAME).toMatch(/text-3xl/);
  });

  it('does not contain layout/color tokens — emoji is purely typographic here', () => {
    // emoji의 색은 글리프 자체가 결정 — text-color/bg/flex 등 다른 토큰이 들어가면
    // 책임이 흐려지고 LOGO_BADGE_CLASSNAME과 역할이 겹친다.
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\bbg-/);
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\bflex\b/);
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\btext-(white|zinc|red|orange)/);
  });
});
