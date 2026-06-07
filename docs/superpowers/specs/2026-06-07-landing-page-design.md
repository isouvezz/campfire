# 루트 랜딩 페이지 + 진입 라우팅 이전 설계

**작성일:** 2026-06-07
**목표:** 루트 `/`를 Discord식 공개 소개/랜딩(히어로 1뷰)으로 만들고, 기존 `/`의 앱 진입 리다이렉트 로직을 `/c`로 이전한다.

## 배경 / 현재 구조
- `/` (`app/page.tsx`): 인증 게이트 + 첫 클래스→첫 채널 리다이렉트 진입점.
- 앱 본체는 이미 `app/(app)/c/[classId]/...` (그룹 `(app)`의 `layout.tsx`가 서버사이드 인증 가드).
- 모바일(Capacitor)·데스크톱(Electron)은 루트 `https://campfire.likelion.net`(=`/`)를 로드.

## 핵심 결정 (승인됨)
- 로그인된 사용자도 `/` 랜딩 노출(버튼만 적응: 로그아웃=「로그인」, 로그인=「앱 열기」→`/c`).
- 네이티브 진입 URL config도 이번 작업 포함(리빌드·스토어·재서명은 오너 수행).
- 배경: 캠프파이어 웜 그라데이션(오렌지→다크), 1뷰·스크롤 없음.
- 다운로드: OS 자동 감지 단일 버튼(+다른 플랫폼 보조 링크).
- 「브라우저에서 사용하기」 보조 링크 포함.

## 아키텍처

### 라우팅
```
/               공개 랜딩 (server page.tsx → auth()로 isLoggedIn만 읽어 client <Landing>)
/c              앱 진입 (신규 (app)/c/page.tsx: 현 루트 로직 이식)
/c/[classId]/…  기존 그대로
```
- `middleware.ts`: 공개 허용 목록에 `/`(정확히 일치) 추가. 나머지 가드 유지.
- `/c`는 `(app)` 그룹 아래 → `(app)/layout.tsx` 인증 가드 자동 적용(미인증→`/login`).

### 랜딩 페이지
- `app/page.tsx` (server): `const session = await auth();` → `<Landing isLoggedIn={!!session?.user} />`.
- `app/_landing/Landing.tsx` (client):
  - **네이티브 가드**: 마운트 시 `isNativeMobile()`(Capacitor) || `!!window.campfireDesktop`(Electron)이면 `router.replace('/c')`. 구버전 설치 앱까지 전부 앱으로 진입(랜딩 미노출). 모바일은 Capacitor 스플래시가 깜빡임을 가림.
  - **헤더**: 좌 `CAMPFIRE` 워드마크, 우 `isLoggedIn ? [앱 열기](→/c) : [로그인](→/login)`.
  - **히어로**: `🔥 CAMPFIRE` + 한 줄 소개("멋쟁이사자처럼 교육 플랫폼") + 「데스크톱 앱 다운로드」(OS 감지) + 「브라우저에서 사용하기 →」(→`/c`).
  - **푸터**: 최소(© 멋쟁이사자처럼 · 이용약관→`/terms`).
  - **배경**: 고정 캠프파이어 웜 그라데이션(테마 무관, 다크 기반).
- **다운로드 버튼**: client에서 OS 감지 → 주 버튼 링크.
  - mac → `/api/download/mac-arm64` (보조: Intel Mac → `/api/download/mac-intel`)
  - windows → `/api/download/windows`
  - 그 외/모름 → mac-arm64 기본 + 보조로 나머지 노출.

### 진입 리다이렉트 (`/c`)
- `app/(app)/c/page.tsx` (server): 현 `app/page.tsx` 로직 이식.
  - 첫 enrollment(class.createdAt asc) → TEXT/ANNOUNCEMENT 중 position 최소 채널 → `redirect('/c/{classId}/chat/{channelId}')`.
  - 채널 없으면 `/c/{classId}/chat`, enrollment 없으면 "등록된 클래스 없음" 안내(현 문구 재사용).
- 경로 생성은 순수함수 `entryRedirectPath(classId, channelId?)`로 추출 → 단위테스트.

## 변경 파일
**웹 라우팅/리다이렉트**
- `app/page.tsx` (교체: 랜딩 서버 래퍼)
- `app/_landing/Landing.tsx` (신규 client), `app/_landing/DownloadButton.tsx`(신규, OS 감지)
- `app/(app)/c/page.tsx` (신규 진입 리다이렉트)
- `app/(app)/c/_lib.ts` + `_lib.test.ts` (entryRedirectPath 순수함수+테스트)
- `middleware.ts` (`/` 공개)
- `lib/auth.ts:57` (`/`→`/c`)
- `app/login/_lib.ts` `LOGIN_REDIRECT_PATH` (`/`→`/c`) + `_lib.test.ts` 기대값
- `app/sso/likelion/route.ts:126` (무클래스 dest `/`→`/c`)
- 인앱 홈링크 `/`→`/c`: `features/chat/components/ChatPanel.tsx:467`, `components/layout/AppShell.tsx:1445`, `app/dm/[channelId]/page.tsx:29`, `app/not-found.tsx:14`

**네이티브/PWA**
- `apps/mobile/capacitor.config.ts` `server.url` → `https://campfire.likelion.net/c`
- `apps/desktop/src/main/window.ts:97` 기본 로드 → `APP_URL`+`/c`(startPath 없을 때)
- `apps/mobile/www/manifest.json` `start_url` → `/c`

## 에러/엣지
- 미인증 네이티브(구버전): `/`→client 가드→`/c`→layout 가드→`/login`. (랜딩 미노출)
- 미인증 웹: `/` 랜딩 정상 노출(미들웨어 공개). `/c` 직접 접근 시 `/login?callbackUrl=/c`.
- 로그인 후 기본 복귀: callbackUrl 없으면 `/c`.
- 다운로드 피드 장애: `/api/download/*`가 502 — 버튼은 그대로(기존 라우트 동작).

## 테스트
- `entryRedirectPath` 순수함수 단위테스트(채널 있음/없음).
- `login/_lib.test.ts` 기본 리다이렉트 `/c` 반영.
- 랜딩 시각 검증: Playwright로 `/` 렌더(로그아웃/로그인 버튼 상태), 모바일 가드 동작.

## 범위 밖
스크롤 섹션·기능 소개·블로그·다국어. 1뷰 히어로만.
