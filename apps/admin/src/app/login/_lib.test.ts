import { describe, expect, it } from 'vitest';
import {
  ADMIN_ONLY_ERROR,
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
  parseAdminLoginErrorMessage,
  validateLoginInput,
} from './_lib';

describe('validateLoginInput', () => {
  it('returns empty-input error when both fields blank', () => {
    expect(validateLoginInput('', '')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when email is whitespace', () => {
    expect(validateLoginInput('   ', 'password')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns empty-input error when password is whitespace', () => {
    expect(validateLoginInput('admin@example.com', '\t\n')).toBe(EMPTY_INPUT_ERROR);
  });

  it('returns null when both fields have content', () => {
    expect(validateLoginInput('admin@example.com', 'pw')).toBeNull();
  });
});

describe('parseAdminLoginErrorMessage', () => {
  it('returns admin-only message when server signals "Admin access only"', () => {
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only' })).toBe(ADMIN_ONLY_ERROR);
  });

  it('falls back to credential error for unrelated server error string', () => {
    expect(parseAdminLoginErrorMessage({ error: 'Invalid credentials' })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back to credential error for null/undefined', () => {
    expect(parseAdminLoginErrorMessage(null)).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage(undefined)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error key is missing', () => {
    expect(parseAdminLoginErrorMessage({})).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when error is an object (not the admin-only string)', () => {
    expect(parseAdminLoginErrorMessage({ error: { message: 'Admin access only' } })).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('falls back when input is a string or number', () => {
    expect(parseAdminLoginErrorMessage('Admin access only')).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage(42)).toBe(INVALID_CREDENTIAL_ERROR);
  });

  it('exact-match: similar but distinct strings do not promote to admin-only', () => {
    expect(parseAdminLoginErrorMessage({ error: 'admin access only' })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only ' })).toBe(INVALID_CREDENTIAL_ERROR);
    expect(parseAdminLoginErrorMessage({ error: 'Admin access only!' })).toBe(INVALID_CREDENTIAL_ERROR);
  });
});

describe('endpoint constants', () => {
  it('LOGIN_API_ENDPOINT points at /admin/api/login', () => {
    expect(LOGIN_API_ENDPOINT).toBe('/admin/api/login');
  });

  it('LOGIN_REDIRECT_PATH points at /admin', () => {
    expect(LOGIN_REDIRECT_PATH).toBe('/admin');
  });

  it('admin endpoint and redirect are distinct from web (/api/login, /)', () => {
    // Sanity: admin must NOT collide with web defaults — different mount points.
    expect(LOGIN_API_ENDPOINT).not.toBe('/api/login');
    expect(LOGIN_REDIRECT_PATH).not.toBe('/');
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
    const init = buildLoginRequestInit('admin@example.com', 's3cret');
    expect(typeof init.body).toBe('string');
    expect(JSON.parse(init.body as string)).toEqual({
      email: 'admin@example.com',
      password: 's3cret',
    });
  });

  it('preserves unicode in email/password without mangling', () => {
    const init = buildLoginRequestInit('관리자@likelion.org', '관리자비번🔧');
    expect(JSON.parse(init.body as string)).toEqual({
      email: '관리자@likelion.org',
      password: '관리자비번🔧',
    });
  });

  it('escapes embedded double-quotes safely (valid JSON)', () => {
    const init = buildLoginRequestInit('x"y@example.com', 'p"q');
    const body = init.body as string;
    expect(() => JSON.parse(body)).not.toThrow();
    expect(JSON.parse(body)).toEqual({ email: 'x"y@example.com', password: 'p"q' });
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

  it('admin-side LOGIN_ERROR_ID is namespaced distinct from web (avoids collision when both load)', () => {
    expect(LOGIN_ERROR_ID).toBe('admin-login-error');
    expect(LOGIN_ERROR_ID).not.toBe('login-error');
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

  it('locks the dark page background (#1e1f22) — brand surface contract', () => {
    // 브랜드 토큰. 다크 surface가 카드(#2c2e35)와 분리되도록 잠근다.
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/bg-\[#1e1f22\]/);
  });

  it('reserves horizontal padding so card never touches viewport edge on narrow screens', () => {
    // 좁은 뷰포트에서도 카드가 가장자리 붙지 않도록 px- 토큰이 invariant.
    expect(PAGE_CONTAINER_CLASSNAME).toMatch(/\bpx-/);
  });

  it('shares exact bytes with web /login PAGE_CONTAINER_CLASSNAME (visual parity invariant)', () => {
    // admin과 web 로그인 페이지가 동일 시각 surface여야 한다 — 한쪽만 디자인이 드리프트하면
    // 사용자가 두 사이트가 같은 제품임을 인지하지 못한다. 값을 import해 비교하지 않는 이유는
    // _lib.ts가 각 앱의 격리된 build graph에 속해 cross-app import를 만들면 결합이 늘기 때문.
    // 대신 정확한 토큰들이 동일하게 잠긴 invariant를 명시한다.
    expect(PAGE_CONTAINER_CLASSNAME).toBe(
      'flex min-h-screen items-center justify-center bg-[#1e1f22] px-4',
    );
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

  it('carries dark card background (#2c2e35) distinct from page bg (#1e1f22)', () => {
    // 카드와 페이지 배경이 시각 계층(layer)을 만든다 — 같은 색이 되면 카드 경계 사라진다.
    expect(LOGIN_CARD_CLASSNAME).toMatch(/bg-\[#2c2e35\]/);
    expect(LOGIN_CARD_CLASSNAME).not.toMatch(/bg-\[#1e1f22\]/);
  });

  it('has a border + shadow combination — card lift contract', () => {
    // border만 있으면 평면이고 shadow만 있으면 경계 모호. 둘 다 있어야 카드 lift 효과.
    expect(LOGIN_CARD_CLASSNAME).toMatch(/\bborder\b/);
    expect(LOGIN_CARD_CLASSNAME).toMatch(/shadow-/);
  });

  it('shares exact bytes with web /login LOGIN_CARD_CLASSNAME (visual parity invariant)', () => {
    // admin과 web 로그인 카드가 동일 시각 surface여야 한다 — 위 PAGE_CONTAINER 동일 사유.
    expect(LOGIN_CARD_CLASSNAME).toBe(
      'rounded-xl border border-[#202225] bg-[#2c2e35]/90 p-6 shadow-xl backdrop-blur-sm',
    );
  });
});

describe('BRANDING_HEADER_CLASSNAME', () => {
  it('is a non-empty string (centralized branding-header style)', () => {
    expect(typeof BRANDING_HEADER_CLASSNAME).toBe('string');
    expect(BRANDING_HEADER_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('reserves bottom margin to separate brand block from card (mb-8)', () => {
    expect(BRANDING_HEADER_CLASSNAME).toMatch(/\bmb-8\b/);
  });

  it('centers all child text horizontally (text-center)', () => {
    expect(BRANDING_HEADER_CLASSNAME).toMatch(/text-center/);
  });

  it('shares exact bytes with web /login BRANDING_HEADER_CLASSNAME (visual parity invariant)', () => {
    // admin과 web 로그인 브랜딩 헤더가 동일 layout이어야 한다.
    expect(BRANDING_HEADER_CLASSNAME).toBe('mb-8 text-center');
  });
});

describe('LOGO_BADGE_CLASSNAME', () => {
  it('is a non-empty string (centralized logo-badge style)', () => {
    expect(typeof LOGO_BADGE_CLASSNAME).toBe('string');
    expect(LOGO_BADGE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('locks the orange brand gradient (from-orange-500 to-orange-700)', () => {
    expect(LOGO_BADGE_CLASSNAME).toMatch(/bg-gradient-to-br/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/from-orange-500/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/to-orange-700/);
  });

  it('is a 16x16 rounded square (h-16 w-16 rounded-2xl)', () => {
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bh-16\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bw-16\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/rounded-2xl/);
  });

  it('centers the emoji child via flex + items-center + justify-center', () => {
    expect(LOGO_BADGE_CLASSNAME).toMatch(/\bflex\b/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/items-center/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/justify-center/);
  });

  it('carries glow shadow that matches the orange brand (shadow-orange-600)', () => {
    expect(LOGO_BADGE_CLASSNAME).toMatch(/shadow-lg/);
    expect(LOGO_BADGE_CLASSNAME).toMatch(/shadow-orange-600/);
  });

  it('is horizontally centered within its parent (mx-auto)', () => {
    expect(LOGO_BADGE_CLASSNAME).toMatch(/mx-auto/);
  });

  it('shares exact bytes with web /login LOGO_BADGE_CLASSNAME (visual parity invariant)', () => {
    // admin emoji는 🔧, web은 🔥로 다르지만 감싸는 뱃지는 동일 시각 surface여야 한다.
    expect(LOGO_BADGE_CLASSNAME).toBe(
      'mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-lg shadow-orange-600/20',
    );
  });
});

describe('BRAND_TITLE_CLASSNAME', () => {
  it('is a non-empty string (centralized brand-title style)', () => {
    expect(typeof BRAND_TITLE_CLASSNAME).toBe('string');
    expect(BRAND_TITLE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses 2xl bold typography — top of visual hierarchy', () => {
    expect(BRAND_TITLE_CLASSNAME).toMatch(/text-2xl/);
    expect(BRAND_TITLE_CLASSNAME).toMatch(/font-bold/);
  });

  it('uses tight tracking so display-size text reads compact', () => {
    expect(BRAND_TITLE_CLASSNAME).toMatch(/tracking-tight/);
  });

  it('locks white foreground for max contrast on dark page bg', () => {
    expect(BRAND_TITLE_CLASSNAME).toMatch(/text-white/);
  });

  it('shares exact bytes with web /login BRAND_TITLE_CLASSNAME (visual parity invariant)', () => {
    expect(BRAND_TITLE_CLASSNAME).toBe('text-2xl font-bold tracking-tight text-white');
  });
});

describe('BRAND_TAGLINE_CLASSNAME', () => {
  it('is a non-empty string (centralized brand-tagline style)', () => {
    expect(typeof BRAND_TAGLINE_CLASSNAME).toBe('string');
    expect(BRAND_TAGLINE_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses small typography (text-sm) — secondary level under h1', () => {
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/text-sm/);
  });

  it('reserves small top margin so it sits just under h1 (mt-1.5)', () => {
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/mt-1\.5/);
  });

  it('uses muted zinc-500 — subordinate to brand title', () => {
    expect(BRAND_TAGLINE_CLASSNAME).toMatch(/text-zinc-500/);
    expect(BRAND_TAGLINE_CLASSNAME).not.toMatch(/text-white/);
  });

  it('shares exact bytes with web /login BRAND_TAGLINE_CLASSNAME (visual parity invariant)', () => {
    expect(BRAND_TAGLINE_CLASSNAME).toBe('mt-1.5 text-sm text-zinc-500');
  });
});

describe('FORM_CLASSNAME', () => {
  it('is a non-empty string (centralized form layout)', () => {
    expect(typeof FORM_CLASSNAME).toBe('string');
    expect(FORM_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('locks vertical spacing between form children at space-y-4', () => {
    expect(FORM_CLASSNAME).toMatch(/space-y-4/);
  });

  it('shares exact bytes with web /login FORM_CLASSNAME (visual parity invariant)', () => {
    // admin과 web의 form 자식 간 간격이 동일해야 한다.
    expect(FORM_CLASSNAME).toBe('space-y-4');
  });
});

describe('CARD_OUTER_WRAPPER_CLASSNAME', () => {
  it('is a non-empty string (centralized card outer wrapper style)', () => {
    expect(typeof CARD_OUTER_WRAPPER_CLASSNAME).toBe('string');
    expect(CARD_OUTER_WRAPPER_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses w-full so wrapper grows to fill its parent column', () => {
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/\bw-full\b/);
  });

  it('caps width at max-w-sm so card never gets wider than ~24rem on desktop', () => {
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/max-w-sm/);
  });

  it('applies fade-in animation on mount (animate-fade-in)', () => {
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toMatch(/animate-fade-in/);
  });

  it('shares exact bytes with web /login CARD_OUTER_WRAPPER_CLASSNAME (visual parity invariant)', () => {
    // admin과 web 카드의 outer wrapper가 동일 폭/애니메이션 contract를 가져야 한다.
    expect(CARD_OUTER_WRAPPER_CLASSNAME).toBe('w-full max-w-sm animate-fade-in');
  });
});

describe('LOGO_EMOJI_CLASSNAME', () => {
  it('is a non-empty string (centralized logo emoji style)', () => {
    expect(typeof LOGO_EMOJI_CLASSNAME).toBe('string');
    expect(LOGO_EMOJI_CLASSNAME.length).toBeGreaterThan(0);
  });

  it('uses text-3xl typography — emoji fills the badge without overflow', () => {
    expect(LOGO_EMOJI_CLASSNAME).toMatch(/text-3xl/);
  });

  it('does not contain layout/color tokens — emoji is purely typographic here', () => {
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\bbg-/);
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\bflex\b/);
    expect(LOGO_EMOJI_CLASSNAME).not.toMatch(/\btext-(white|zinc|red|orange)/);
  });

  it('shares exact bytes with web /login LOGO_EMOJI_CLASSNAME (visual parity invariant)', () => {
    // web "🔥" / admin "🔧" emoji 둘 다 동일 typography로 잠금.
    expect(LOGO_EMOJI_CLASSNAME).toBe('text-3xl');
  });
});
