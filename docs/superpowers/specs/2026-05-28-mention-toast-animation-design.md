# 멘션 토스트 애니메이션 (우측 슬라이드인 + 등장/사라짐)

**날짜**: 2026-05-28
**상태**: 승인됨 (오너)
**브랜치**: `feat/mention-toast-animation`

## 배경
멘션/DM 인앱 토스트(`MentionToastStack`, PR #33)에 애니메이션을 입힌다. 현재 적용된 `animate-in slide-in-from-right`는 `tailwindcss-animate` 플러그인 클래스인데 이 프로젝트엔 플러그인이 미설치·미등록(`plugins: []`)이라 **무효(no-op)** — 사실상 애니메이션 없이 즉시 나타난다. 프로젝트는 커스텀 keyframe 방식(`fade-in`/`slide-up`/`reactionToast`)을 쓰므로 동일 방식으로 실제 애니메이션을 추가한다.

## 결정 (오너 합의)
- 모션: **우측에서 슬라이드인 + 페이드**.
- 범위: **등장 + 사라짐**(자동소멸/X 클릭 시 페이드아웃, 즉시 제거 X).

## 구현

### 1. keyframe (`tailwind.config.ts` — 기존 fade-in/slide-up과 동일 위치)
- `mention-toast-in` (~220ms ease-out): `opacity 0, translateX(16px)` → `opacity 1, translateX(0)`.
- `mention-toast-out` (~180ms ease-in, `forwards`): 역방향(오른쪽으로 빠지며 페이드아웃).
- 무효 클래스 `animate-in slide-in-from-right`는 제거.

### 2. 등장+사라짐 상태 (`AppShell`)
- 토스트 state 객체에 `exiting?: boolean` 추가.
- `beginDismiss(id)`: `exiting=true` 표시 → `EXIT_MS(180ms)` 뒤 state에서 제거.
- 6초 자동 소멸·X 클릭(`dismissMentionToast`) 모두 `beginDismiss` 경유.
- 클릭 이동(`selectMentionToast`)은 화면 전환되므로 즉시 제거.

### 3. 렌더 (`MentionToastStack`)
- 각 아이템: `t.exiting ? 'animate-mention-toast-out' : 'animate-mention-toast-in'`.
- 인라인 무효 클래스 제거.

### 4. 접근성 (`globals.css`)
- `@media (prefers-reduced-motion: reduce)`에서 두 애니메이션 duration ~0(모션 없이 즉시).

## 테스트
- `MentionToastStack`: `exiting` 토스트는 out-애니 클래스, 일반은 in-애니 클래스 적용. 기존 렌더/클릭/닫기 테스트 유지.

## 비범위
- 스택 reflow 애니메이션, 사운드/진동 미포함.
