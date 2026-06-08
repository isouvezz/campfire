// Pure helpers for the web login form.
// Extracted from page.tsx to enable unit testing of the input-validation and
// API error parsing without rendering the React component.

export const EMPTY_INPUT_ERROR = '이메일과 비밀번호를 입력해주세요.';
export const INVALID_CREDENTIAL_ERROR = '이메일 또는 비밀번호가 올바르지 않습니다.';
export const NETWORK_ERROR = '서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.';

export const LOGIN_API_ENDPOINT = '/api/login';
// 로그인 후 기본 복귀 경로 — 앱 진입점(/c). 루트 /는 공개 랜딩이 됨.
export const LOGIN_REDIRECT_PATH = '/c';

// 로그인 후 복귀 경로 검증 — 오픈 리다이렉트 방지.
// 같은 출처 상대경로(단일 '/'로 시작)만 허용하고, 프로토콜-상대(//)·백슬래시 트릭·
// /login 자기참조는 거부해 기본 경로로 폴백한다.
export function resolveSafeCallbackUrl(raw: string | null | undefined): string {
  if (!raw) return LOGIN_REDIRECT_PATH;
  if (!raw.startsWith('/')) return LOGIN_REDIRECT_PATH;            // 절대/외부 URL 거부
  if (raw.startsWith('//') || raw.startsWith('/\\')) return LOGIN_REDIRECT_PATH; // 프로토콜-상대 거부
  if (raw === '/login' || raw.startsWith('/login?') || raw.startsWith('/login/')) return LOGIN_REDIRECT_PATH; // 자기참조 루프 방지
  return raw;
}

// 로그인 에러 alert 영역의 DOM id. input의 aria-describedby가 이 id를 참조해
// 스크린리더가 invalid input을 안내할 때 에러 메시지를 함께 읽어준다.
export const LOGIN_ERROR_ID = 'login-error';

export function validateLoginInput(email: string, password: string): string | null {
  if (!email.trim() || !password.trim()) return EMPTY_INPUT_ERROR;
  return null;
}

// fetch RequestInit 빌더. method/headers/body가 page.tsx 인라인 대신 단일 source로 일관됨.
export function buildLoginRequestInit(email: string, password: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  };
}

// API 실패 응답에서 에러 메시지 추출. 응답 본문이 없거나 형식이 어긋나면 기본 문구.
export function parseLoginErrorMessage(json: unknown): string {
  if (json && typeof json === 'object') {
    const err = (json as { error?: unknown }).error;
    if (err && typeof err === 'object') {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.length > 0) return msg;
    }
  }
  return INVALID_CREDENTIAL_ERROR;
}

// input element용 a11y 속성. 에러 발생 시 aria-invalid=true로 표시하고
// aria-describedby로 LOGIN_ERROR_ID(에러 영역)와 연결해 SR이 에러 문구를 읽도록 한다.
// 에러 없을 때 aria-describedby를 undefined로 두어 스크린리더가 빈 영역을 참조하지 않게 한다.
export function getInputAriaProps(hasError: boolean): {
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
} {
  return {
    'aria-invalid': hasError,
    'aria-describedby': hasError ? LOGIN_ERROR_ID : undefined,
  };
}

// 에러 alert 영역 a11y 속성. role=alert가 implicit aria-live=assertive를 가져
// 스크린리더가 즉시 안내한다. id는 input의 aria-describedby 타깃과 일치.
export const ERROR_ALERT_PROPS = {
  role: 'alert',
  id: LOGIN_ERROR_ID,
} as const;

// submit 버튼/form의 로딩 상태 a11y 속성. aria-busy=true는 SR이 진행 중임을 알리고
// aria-disabled는 disabled와 별도로 SR이 인터랙션 불가를 인지하게 한다.
export function getSubmitAriaProps(isLoading: boolean): {
  'aria-busy': boolean;
  'aria-disabled': boolean;
} {
  return {
    'aria-busy': isLoading,
    'aria-disabled': isLoading,
  };
}

// 입력 필드(email/password) 공유 className. page.tsx의 두 input(email, password)이
// 동일한 시각 스타일을 가져 중복 인라인 노출되던 것을 단일 source로 통합한다.
// 우주 배경 글래스 카드용 — 반투명 입력 + 흰 텍스트.
export const INPUT_CLASSNAME =
  'w-full rounded-lg border border-white/15 bg-white/5 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-white/40 transition-colors focus:border-orange-400/60 focus:outline-none focus:ring-1 focus:ring-orange-400/40';

// 입력 라벨(이메일/비밀번호) 공유 className. 두 label이 동일 typography를 갖던
// 중복을 제거하고 디자인 시스템 변경 시 한 곳만 수정하면 되도록 한다.
export const LABEL_CLASSNAME =
  'mb-1.5 block text-xs font-medium uppercase tracking-wider text-zinc-400';

// 에러 alert 영역의 시각 token. role=alert 배너의 배경/패딩/타이포그래피를
// page.tsx의 인라인 className 대신 단일 source로 통합한다. 색상(red-950/red-400)은
// 위험 상태 시각 신호로 디자인 토큰 계약의 일부이므로 회귀 방지를 위해 잠근다.
export const ERROR_ALERT_CLASSNAME =
  'flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/15 px-3 py-2.5 text-sm text-red-300';

// 로그인 페이지 outer container className. min-h-screen + flex centering으로 카드를
// 뷰포트 정중앙에 배치하고 다크 배경(#1e1f22)을 page level에서 잠근다. page.tsx에
// 인라인으로 흩어져 있던 viewport 정렬 계약을 단일 source로 통합한다.
export const PAGE_CONTAINER_CLASSNAME =
  'flex min-h-screen items-center justify-center bg-code-bg px-4';

// 로그인 카드(input/error/submit를 감싸는 panel) 시각 디자인-토큰.
// rounded + border + dark bg + shadow는 카드가 배경과 분리된 surface로 읽히게 하는
// 디자인 계약의 일부. backdrop-blur는 레이어 깊이를 만든다. 회귀 방지 위해 잠근다.
// 우주 배경 위 글래스 카드 — 반투명 + 블러 + 옅은 흰 보더로 '떠있는' 유리 느낌.
export const LOGIN_CARD_CLASSNAME =
  'rounded-2xl border border-white/10 bg-white/5 p-6 shadow-2xl backdrop-blur-md';

// 브랜딩 헤더(로고 + 제목 + 태그라인을 감싸는 영역) className. mb-8로 카드와 간격을 두고
// text-center로 모든 자식을 가로 정렬한다. web/admin 로그인 페이지 모두 동일 invariant.
export const BRANDING_HEADER_CLASSNAME = 'mb-8 text-center';

// 로고 뱃지(emoji를 감싸는 gradient 박스) className. orange-500→700 그라데이션 + shadow가
// 브랜드 시각 신호. 16x16 정사각형 + rounded-2xl이 형태 invariant. web/admin 동일.
export const LOGO_BADGE_CLASSNAME =
  'mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-orange-700 shadow-lg shadow-orange-600/20';

// 브랜드 제목(h1) className. 2xl + bold + tracking-tight가 시각 위계의 최상단.
// web "Campfire" / admin "Campfire Admin" 둘 다 동일 typography 사용.
export const BRAND_TITLE_CLASSNAME = 'text-2xl font-bold tracking-tight text-foreground-strong';

// 브랜드 태그라인(제목 아래 부제) className. 작은 회색 텍스트로 제목과 시각 대조를 만든다.
// web "멋쟁이사자처럼 교육 플랫폼" / admin "관리자 전용 로그인" 둘 다 동일 typography.
export const BRAND_TAGLINE_CLASSNAME = 'mt-1.5 text-sm text-subtle-foreground';

// form className. 자식(input group/error/submit)들 사이 수직 간격을 균일하게 잠근다.
// space-y-4가 contract — 더 빡빡해지면 폼이 답답하고 더 넓어지면 카드가 길어진다.
export const FORM_CLASSNAME = 'space-y-4';

// 카드 outer wrapper className. branding header + login card를 한 column으로 묶고
// max-w-sm으로 폭을 잠궈 모바일/데스크탑 모두 카드 폭이 일정하게 보이게 한다.
// animate-fade-in은 페이지 진입 시 부드럽게 등장하는 시각 contract — 회귀로 사라지면
// 카드가 갑자기 튀어나와 사용자에게 거친 인상을 남긴다. web/admin 동일 invariant.
export const CARD_OUTER_WRAPPER_CLASSNAME = 'relative z-10 w-full max-w-sm animate-fade-in';

// 로고 뱃지 안의 emoji span className. text-3xl이 emoji 크기 contract —
// 너무 작으면 brand 가독성 손실, 너무 크면 16x16 박스 밖으로 넘친다.
// web "🔥" / admin "🔧" 둘 다 동일 typography 사용. 회귀 방지 위해 잠근다.
export const LOGO_EMOJI_CLASSNAME = 'text-3xl';
