# 스레드 목록: 원본 메시지 점프 + 채널 전환 플리커 수정

- 날짜: 2026-06-05
- 범위: 우측 사이드바 '스레드'(ThreadListPanel) 관련 2건 (별도 PR `fix/crossclass-inbox-nav` 후속 작업으로 동일 브랜치에 포함)
- 영역: `apps/web` 채팅 기능. 서버/마이그레이션 변경 없음. 금지 영역 무관.

## 배경

우측 사이드바 '스레드' 패널(`ThreadListPanel`)은 현재 채널에서 답글이 달린 부모 메시지 목록을 보여준다. 두 가지 UX 문제가 보고됨:

1. **원본으로 이동 불가**: 목록 항목 클릭 시 우측 답글 패널(ThreadPanel)만 열리고, 메인 채널 타임라인의 원본(부모) 메시지로 스크롤/하이라이트되지 않는다. 사용자가 대화 맥락(원본의 위치)을 잡을 수 없다.
2. **채널 전환 플리커**: 스레드 목록을 열어둔 채 채널을 전환하면, 옛 채널의 스레드 목록이 한 프레임 보였다가 새 채널 목록으로 다시 렌더되는 깜빡임이 발생한다.

표준 레퍼런스:
- **Discord**: 답글 참조 클릭 → 메인 채널 원본으로 점프 + 일시 하이라이트.
- **Slack**: Threads 뷰 클릭 → 우측 답글 패널 오픈. 메시지 단위 'Jump to message'로 채널 위치 이동.
- 본 설계는 둘을 결합: **클릭 시 메인 채널 원본으로 점프(스크롤+하이라이트) + 답글 패널 오픈을 동시에** 한다.

## 기존 구조 (재사용 자산)

- `targetMessageId`(string|null) prop 하나가 (a) `useMessages(channelId, …, targetMessageId)`의 **미로드 메시지 주변 컨텍스트 fetch-around**와 (b) `MessageList`의 **스크롤+하이라이트(2초)**를 동시에 구동한다. 멘션/검색 네비게이션이 이 경로를 사용.
- `MessageList`는 같은 id 재설정 시 재스크롤을 막는다(`scrolledForTargetRef` dedup — `sorted` 변동 시 반복 스크롤 방지용).
- `ThreadListPanel` 클릭 → ChatPanel `openThreadById(parentId, undefined, true)` → 답글 패널 오픈(`fromList=true` → 닫으면 목록으로 복귀).
- `ChatPanel`은 AppShell에서 채널별 `key` 없이 마운트됨 → 채널 전환 시 remount 안 되고 prop만 변경.
- 채널 전환 시 답글 패널 등 스레드 상태 리셋은 `ChatPanel.tsx:196` **useEffect**(렌더 후)에서 수행. `ThreadListPanel`은 자체 `channelId` prop으로 동작하며 `isThreadListOpen`은 전환 시 유지된다.

---

## 기능 1: 스레드 목록 클릭 → 원본 메시지 점프 + 답글 패널

### 동작 (수용 기준)
- 스레드 목록 항목 클릭 시:
  1. 메인 채널 타임라인이 해당 **부모 메시지**로 부드럽게 스크롤되고 기존 하이라이트(2초)가 적용된다.
  2. 부모 메시지가 미로드 상태면 주변 컨텍스트를 자동 fetch한 뒤 스크롤한다.
  3. 우측 답글 패널이 함께 열린다(기존 동작 유지, 닫으면 목록 복귀).
- **같은 스레드를 다시 클릭**하면 다시 스크롤+하이라이트된다(이미 중앙에 있어도).

### 접근 (Approach A — ChatPanel 내부 스크롤 타깃)
AppShell까지 올리지 않고 ChatPanel 내부에서 처리한다(`fromList` 복귀 UX 보존, 변경 국소화).

- `ChatPanel`에 로컬 스크롤 타깃 상태를 둔다: `localScrollTarget: string | null`.
- `useMessages`와 `MessageList`에 넘기는 값을 `effectiveTarget = localScrollTarget ?? targetMessageId(prop)`로 일원화한다(미로드 부모 fetch-around 재사용).
- 스레드 목록 `onOpenThread` 핸들러를 다음으로 변경:
  - `setLocalScrollTarget(parentId)` (→ 메인 스크롤+하이라이트+fetch)
  - `openThreadById(parentId, undefined, true)` (→ 답글 패널, 기존)
- prop `targetMessageId`가 새로 들어오면(멘션/검색 네비) `localScrollTarget`을 클리어해 stale 타깃이 우선되지 않게 한다.

### 재클릭 재스크롤 (nonce)
`MessageList`는 같은 id에 대해 재스크롤하지 않으므로, 스크롤 트리거에 **nonce(증가 카운터)**를 도입한다.
- `MessageList`의 스크롤 effect를 `(targetMessageId, scrollNonce)` 변화 기준으로 동작시키고, dedup 키를 nonce로 둔다(`sorted` 변동에 의한 반복 스크롤 방지 의도는 유지).
- ChatPanel은 스레드 클릭마다 nonce를 증가시켜 같은 부모도 재스크롤되게 한다.
- 멘션/검색 경로는 기존대로 `targetMessageId` 변경으로 스크롤되며, nonce 미사용 시에도 회귀가 없도록 한다(nonce 기본/옵셔널 처리).

> v1 단순화 옵션: nonce가 과하면 재클릭 재스크롤을 생략하고 id 변경 기반만 유지 가능. 기본은 nonce 포함.

### 범위 밖
- '내 알림'의 스레드답글 클릭(별도 경로, 이미 cross-class 수정 완료).
- cross-channel 점프(스레드 목록은 현재 채널 한정이라 부모는 항상 현재 채널).

---

## 기능 2: 채널 전환 시 스레드 목록 플리커 제거

### 원인
스레드 목록이 열린 채 채널 전환 시 `ThreadListPanel`의 `threads` state가 옛 채널 목록을 들고 있고, refetch는 `channelId` 변경에 따른 useEffect(렌더 후)에서 일어난다. 따라서 전환 첫 렌더에서 **옛 채널 threads가 1프레임 표시**된 뒤 스켈레톤 → 새 목록 순으로 깜빡인다.

### 수정
- `ChatPanel`에서 `ThreadListPanel`에 **`key={channelId}`**를 부여해 채널 전환 시 새로 마운트한다 → 옛 채널 `threads`가 stale 프레임으로 새지 않는다. 목록은 열린 상태(`isThreadListOpen`) 유지 → 새 채널 스레드로 자연 전환(슬랙식).
- 빈상태("아직 스레드가 없습니다") 깜빡임 방지를 위해 `ThreadListPanel`의 초기 `isLoading`을 `true`로 둔다(열렸을 때 첫 렌더가 스켈레톤으로 시작, 곧바로 fetch).

### 범위 밖
- 답글 패널(ThreadPanel)의 채널 전환 stale 프레임(원인은 동일하나 사용자 보고는 목록에 한정). 현 PR에서는 다루지 않음(필요 시 후속).

---

## 테스트

- **기능 1**: ChatPanel 스레드 클릭 핸들러가 (a) 스크롤 타깃 설정 (b) 답글 패널 오픈 둘 다 트리거하는지 컴포넌트 테스트. nonce 증가로 같은 부모 재클릭 시 재스크롤되는지 `MessageList` 스크롤 트리거 단위 검증.
- **기능 2**: 채널 전환 시 `ThreadListPanel`이 옛 threads를 렌더하지 않고(remount) 스켈레톤으로 시작하는지. (key 기반 remount는 컴포넌트 키 변경으로 검증)
- 기존 멘션/검색 jump-to-message 회귀 없음 확인(기존 테스트 + 수동).
- `pnpm verify`(lint/typecheck/test) 통과.

## 리스크 / 주의

- `MessageList` 스크롤 트리거를 nonce로 바꾸는 변경은 멘션/검색 경로와 공유 → 회귀 주의(기존 동작 보존 우선, nonce는 추가 트리거로).
- `localScrollTarget` vs prop `targetMessageId` 우선순위 조율(네비 시 클리어) 누락 시 stale 스크롤 가능 → 명시적 클리어 필요.
