# 캠프파이어 튜토리얼 (스포트라이트 투어) 설계

**작성일**: 2026-06-10
**상태**: 설계 확정 (구현 계획 대기)

## 목표

신규 사용자가 첫 진입 시 캠프파이어의 핵심 동선(채널 → 강의 입장 → 채팅 → 멘션 → 내 활동)을 빠르게 익히도록, **설명 대상만 하이라이트하고 나머지는 어둡게 하는** 스포트라이트/코치마크 제품 투어를 제공한다.

## 확정된 결정 (브레인스토밍)

| 항목 | 결정 |
|---|---|
| 범위 | 핵심 동선 **5스텝** (역할 공통) |
| 트리거 | **첫 로그인 자동 + 재생 버튼** |
| "봤음" 저장 | **서버 User 플래그** (기기 간 동기) |
| 대상 역할 | **전 역할 공통 1개** (강의 스텝만 라벨 조건부) |
| 모바일 | **데스크톱/웹 넓은화면(md+) 먼저** (모바일 자동시작 보류, 전용 스텝은 후속) |
| 투어 엔진 | **driver.js** (라이브러리) |

## 스텝 구성 (5스텝)

> 스텝 문구는 **현행 코드(2026-06-10) 기준으로 검증**됨. 멘션은 `@` 단일 통합 팝업(`@@` 아님), 강의 진입은 3상태, 채팅 전송은 Enter.

순수 설정(`lib/tutorial/steps.ts`). 각 스텝 = `{ key, selector(data-tour), title, body, role 조건부 텍스트? }`.

1. **채널 사이드바** — 앵커: `ChatSidebar` 스크롤 영역(채널 목록)
   - "주제별 채널을 오가며 대화해요. 공지·질문 등 채널이 카테고리로 나뉘어 있어요."
2. **강의 입장** — 앵커: 사이드바 최상단 `LectureEntry` 버튼 (클릭 시 `/c/{classId}/video` 이동)
   - 일반 참여자: "강의는 여기서 입장해요. 강의가 열리면 LIVE로 표시돼요." (닫혀 있으면 '강의 전' 표시)
   - 모더레이터(강사/보조강사/매니저/ADMIN): "여기서 강의를 열고 입장해요." (닫혀 있으면 '열기' 배지)
   - 역할 판정은 기존 헬퍼 `isLectureModerator(userRole)` + `userRole==='ADMIN'` 재사용. 열림 상태는 `useLectureStatus(classId)`.
3. **채팅 입력** — 앵커: `ChatInput` 폼 컨테이너
   - "메시지를 입력하고 Enter로 보내요(줄바꿈은 Shift+Enter). 파일·이모지·투표도 추가할 수 있어요."
4. **멘션** — 앵커: 스텝3과 동일한 `ChatInput` 폼(멘션 팝업은 `@` 입력 시에만 뜨는 동적 요소라 입력창을 다시 하이라이트하고 설명)
   - "`@`를 입력하면 사람·그룹·전체(@all)를 한 곳에서 멘션할 수 있어요. `#`은 채널을 멘션해요."
5. **내 활동** — 앵커: 채널 헤더 "내 활동" 버튼(aria-label="내 활동", AtSign 아이콘)
   - "나를 향한 멘션·스레드·DM은 여기 '내 활동'에 모여요." (탭: 전체/DM/멘션/스레드)

### data-tour 앵커 (검증된 대상)

| 스텝 | 파일 | 부착 요소 | data-tour |
|---|---|---|---|
| 1 채널 사이드바 | `components/layout/sidebars/ChatSidebar.tsx` | 스크롤 영역 `div[ref=scrollRef]` (~L297) | `channel-sidebar` |
| 2 강의 입장 | `components/layout/sidebars/LectureEntry.tsx` | 진입 `button` (~L19) | `lecture-entry` |
| 3 채팅 입력 / 4 멘션 | `features/chat/components/ChatInput.tsx` | `form#chat-input-form` (~L720) | `chat-input-form` |
| 5 내 활동 | `features/chat/components/ChatPanel.tsx` | 헤더 "내 활동" `button`(aria-label="내 활동", ~L703) | `activity-button` |

비-compose ChatInput만 부착(composeMode 자동메시지 에디터 제외). 모바일 헤더 버튼(ChatPanel ~L765)은 v1 자동시작 비대상.

## 아키텍처 / 컴포넌트 (격리 단위)

- **`apps/web/src/lib/tutorial/steps.ts`** — 스텝 정의(순수). 역할 인자를 받아 조건부 텍스트 반환. selector는 `[data-tour="..."]`.
- **`apps/web/src/features/tutorial/useTutorial.ts`** — 오케스트레이션 훅.
  - 입력: `tutorialSeenAt`(세션/me), `userRole`/모더레이터 여부, `isDesktop`(md+).
  - 동작: 자동시작 판정(null && md+ && 세션 내 미표시 && 메인 채팅 뷰), driver.js 인스턴스 구동, **DOM에 없는 타깃 스텝 사전 필터**, 완료/스킵 시 `markTutorialSeen()` 호출.
  - 출력: `startTutorial()` (재생 버튼용; 플래그 변경 없음).
- **`apps/web/src/features/tutorial/tutorial.css`** (또는 styled) — driver.js 팝오버·오버레이를 **디자인 토큰(다크/라이트)으로 테마링**. 다크 불가침: `dark:`/CSS 변수로 격리, 라이트는 라이트 토큰값만.
- **`data-tour="..."` 속성(additive)** — `ChatSidebar`(채널 목록), `LectureEntry`, `ChatInput`, `ChatPanel`의 내 활동 버튼.
- **재생 진입점** — `ProfileSettingsModal`에 "튜토리얼 다시 보기" 항목(저클러터, 기존 설정 모달 재사용).
- **AppShell**에서 `useTutorial` 마운트(md+에서만 자동시작 평가).
- **의존성** — `driver.js` 추가(apps/web).

## 서버 / 데이터 흐름 (Review Gate)

- **Prisma**: `User.tutorialSeenAt DateTime?` nullable 컬럼 1개 추가.
  - 오프라인 `prisma migrate diff`로 마이그레이션 파일 생성, 적용은 배포 시 승인 후.
  - 금지영역(NextAuth core·Socket.io room/event·LiveKit token/webhook) 무관 — User 모델 additive 컬럼.
- **읽기**: 세션/me 페이로드(클라가 이미 user 정보를 받는 경로)에 `tutorialSeenAt` 포함.
- **쓰기**: `PATCH /api/v1/me/tutorial` — 인증 필수, `tutorialSeenAt=now()` 멱등 세팅(이미 값 있으면 no-op).
- **흐름**: 로그인 → me.tutorialSeenAt null && md+ && 세션 미표시 → 메인 채팅 뷰 렌더 완료 후 자동 시작 → 완료/스킵 시 PATCH. 재생 버튼은 `start()`만.

## 엣지케이스 / 에러 처리

- **타깃 없음**: 스텝 selector가 DOM에 없으면(LectureEntry 미표시·채널 미로딩 등) 사전 필터로 건너뜀 → 빈 스포트라이트 방지.
- **자동시작 타이밍**: 채널·사이드바 렌더 완료 후 시작. 초기 로딩 중·강의/화상 입장 중이면 자동시작 보류(메인 채팅 뷰에서만).
- **기존 오버레이 충돌**: driver.js 오버레이 z-index를 활동허브(z-55)·PiP(z-45)·모달 위로 설정.
- **PATCH 실패**: 투어는 로컬에서 정상 종료(차단 안 함). 플래그 저장만 실패 → 다음 로그인에 재시도(멱등이라 안전). fire-and-forget + 에러 로그.
- **모바일(md 미만)**: 자동시작 no-op. 재생 버튼은 동작하되 모바일 전용 스텝은 v1 미포함(후속).

## 테스트

- **단위**: `steps.ts` 역할 조건부 텍스트, `useTutorial` 자동시작 판정(me mock + md 분기 + 세션 가드), 타깃 없는 스텝 필터링.
- **API**: `PATCH /me/tutorial` 인증·멱등·`now` 세팅.
- driver.js 구동 자체는 단위테스트 곤란 → 오케스트레이션 로직 단위테스트 + **prod 런타임 QA**(자동시작 1회·재생·다크/라이트 테마·타깃 정렬·역할 분기).

## 범위 밖 (후속)

- 모바일 전용 스텝셋(바텀시트·햄버거 기준).
- 역할별 분기 투어(강사 전용 강의 열기·출석 등).
- 6스텝+ 확장(화상/PiP·프로필/상태 등).
