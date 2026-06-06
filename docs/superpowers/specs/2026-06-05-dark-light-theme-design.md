# 다크/라이트 모드 설계 (web 메인 앱)

- 작성일: 2026-06-05
- 대상: `apps/web` (모바일/데스크톱은 web을 WebView로 로드하므로 자동 포함)
- 제외: `apps/admin` (추후 동일 패턴 별도 작업)

## 1. 배경 / 문제

캠프파이어 web 앱은 현재 **다크 전용**이다. 디스코드풍 어두운 색이 코드에 하드코딩돼 있고, 테마 전환 인프라가 전혀 없다.

현황(조사 결과):

- `tailwind.config.ts`에 `darkMode` 설정 없음. 색상은 브랜드 팔레트(`campfire-*`)만 정의.
- `globals.css`에 테마용 CSS 변수(`:root` / `.dark`) 없음. shadcn 토큰(`--background` 등) 미사용.
- 하드코딩 색상 규모: `zinc-*` 982회(127파일) + hex 40종(`#202225`만 136회).
- `next-themes` 미설치, `ThemeProvider`/테마 저장 로직 없음.

따라서 이 작업은 "다크모드 추가"가 아니라 두 부분으로 구성된다:

1. **토큰화** — 하드코딩된 다크 색상(약 1,500곳)을 의미 기반 CSS 변수로 치환. (작업량의 ~90%, 회귀 위험 집중)
2. **라이트 테마 + 토글** — 토큰의 라이트 값 정의 + 전환/저장 UI.

## 2. 결정 사항 (확정)

| 항목 | 결정 |
|------|------|
| 대상 앱 | `apps/web`만 (admin 제외) |
| 기본 테마 처리 | **현재 다크를 1:1 박제**해 다크 토큰 값으로 보존 + 라이트 신규 작성 |
| 기본값 | `dark` (기존 사용자 화면 무변화) |
| 선택지 | 라이트 / 다크 / 시스템(OS auto) 3가지 |
| 저장 | `next-themes` 기반 localStorage (기기별) |
| 토글 UI 위치 | 기존 `ProfileSettingsModal`에 "테마" 섹션 추가 |
| 토큰화 전략 | 하이브리드: 토큰 정의 → 지배색 스크립트 1차 치환 → 영역별 수동 정리 + 라이트 값 |
| 분할 | 영역별 다중 PR (거대 단일 PR 금지) |

## 3. 토큰 체계

`tailwind.config.ts`에 `darkMode: 'class'` 추가. `globals.css`에 `:root`(라이트 기본) / `.dark`(다크) 두 블록으로 CSS 변수 정의. Tailwind `theme.extend.colors`에 토큰을 `hsl(var(--token))` 또는 직접 변수로 등록 → `bg-background`, `text-foreground`, `border-border` 식 사용.

다크 값은 **현재 화면 색 박제**, 라이트 값은 신규(아래는 골격이며 영역 치환 중 확정).

| 토큰 (Tailwind 클래스) | 용도 | 다크 값(박제) | 라이트 값(신규, 초안) |
|------|------|------|------|
| `background` | 앱 최하단 배경 | `#202225` | `#ffffff` |
| `surface` | 채널/메시지 본문 영역 | `#313338` | `#f7f8fa` |
| `surface-raised` | 카드/모달/입력창 | `#2b2d31` | `#ffffff` |
| `border` | 구분선·테두리 | `#1e1f22` | `#e3e5e8` |
| `foreground` | 본문 텍스트 | `zinc-100 (#f4f4f5)` | `#1a1c1e` |
| `muted-foreground` | 보조 텍스트 | `zinc-400 (#a1a1aa)` | `#5c6066` |
| `hover` | 호버 배경 | `zinc-800 (#27272a)` | `#eceef0` |
| `accent` | 브랜드(주황) | `campfire-500` | `campfire-500` (동일) |

브랜드 팔레트(`campfire-*`)와 포커스 링(orange-400/60)은 양쪽 공통 유지.

영역 치환 중 추가가 예상되는 토큰(필요 시 증설):

- 멘션 하이라이트 (현재 blue-400 + bg blue/20)
- 코드블록/인라인코드 (현재 `#1e1f22`, zinc-700/50, orange-300)
- 입력중/리액션/검색 하이라이트
- 스크롤바 thumb (현재 zinc-600/700)
- 위험 액션(red-600 등)은 양쪽 공통일 가능성 높음 — 확인 후 토큰화 여부 결정

## 4. 전환 인프라

- `next-themes` 설치.
- 루트 레이아웃에 `ThemeProvider` 추가: `attribute="class"`, `defaultTheme="dark"`, `enableSystem`, `disableTransitionOnChange`. (SSR hydration 깜빡임은 next-themes 스크립트가 자동 처리)
- `ProfileSettingsModal`에 "테마" 섹션: 라이트/다크/시스템 라디오. `useTheme()`로 `setTheme()` 호출. 새 화면 신설 없이 기존 설정에 합류(재사용 원칙).
- 데스크톱 타이틀바(`html.is-desktop-shell` 배경 `#1e1f22`)·네이티브 모바일 클래스는 테마 변수 참조하도록 정리(라이트에서 흰 깜빡임 방지).

## 5. 작업 분할 (영역별 PR)

각 PR은 머지 전 라이트/다크/시스템 3모드를 실제 화면으로 검증.

1. **PR-1 인프라+토큰**: next-themes, ThemeProvider, `darkMode: 'class'`, 토큰 정의(다크=박제, 라이트=초안), 토글 UI. 이 시점엔 컴포넌트 색은 그대로 → 다크 화면 무변화.
2. **PR-2 지배색 1차 치환**: 상위 ~10색(`#202225`, `zinc-900/800/700`, `#313338`, `#2b2d31`, `#1e1f22` 등)을 스크립트로 토큰 클래스 일괄 치환. 다크 무변화 회귀 검증.
3. **PR-3 사이드바** (채널 목록·서버 레일·카테고리)
4. **PR-4 채팅** (메시지 리스트·입력창·TipTap·스레드·멘션)
5. **PR-5 화상** (VideoRoom·PiP·prejoin·LiveKit UI)
6. **PR-6 모달·설정·기타** (각종 모달, 토스트, 빈 상태, `globals.css` 잔여 하드코딩)

특수 케이스(치환 주의):

- `globals.css`의 TipTap/daily-popup 에디터 하드코딩 rgb 다수 → CSS 변수로.
- 스크롤바·`::selection`·date/time picker invert 필터(라이트에선 invert 불필요).
- LiveKit `.lk-*` 자체 스타일 색.
- highlight.js github-dark 테마 import(라이트에서 코드 가독성) — 후순위 검토.

## 6. 검증

- 영역 PR마다 chrome-devtools로 라이트/다크/시스템 실제 렌더 확인(테스트계정 `cls-backend-5`).
- **회귀 가드(핵심)**: 다크 모드에서 치환 전후 화면이 픽셀 수준으로 동일해야 함(박제 원칙). 달라지면 토큰 매핑 오류.
- `pnpm verify`(lint/typecheck/test) exit 0.
- 변경 도메인 audit 스크립트(있으면) 통과.

## 7. 범위 밖 (이번 작업 제외)

- `apps/admin` 다크/라이트 (별도 작업).
- DB 계정 동기화 저장(현재 localStorage 기기별로 충분, 추후 additive).
- 다크 톤 재디자인(박제만, 톤 개선 안 함).
- 테마별 일러스트/이미지 자산 교체(색만 다룸).

## 8. 리스크

- **회귀**: 같은 hex가 문맥상 다른 의미일 때 스크립트 오치환 → 영역별 수동 검증으로 차단.
- **공유 워크트리 충돌**: 장시간 다영역 작업 → 고유 브랜치명 + 영역 단위 즉시 커밋·푸시.
- **Review Gate**: LiveKit token/webhook, Socket.io room/event 등은 미수정(색 className만 손댐). 화상 UI 색 변경은 토큰 className 한정.
