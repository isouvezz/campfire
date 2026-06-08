# 메시지 점프 파이프라인 수정 설계 (2026-06-08)

## 목표

채팅에서 "특정 메시지로 점프"(스크롤 + 하이라이트) 동작의 두 가지 오동작을 고친다. 이 파이프라인은 **스레드 목록 선택(#318/TASK-6191)·`?msg=` permalink·검색 결과·답장 인용 클릭**이 공유하므로, 한 번 고치면 모든 진입점이 개선된다.

## 증상 (사용자 관측)

1. **스크롤이 목표 메시지까지 못 가고 중간에 멈춤** — 특히 과거(현재 로드 안 된) 메시지로 점프할 때.
2. **하이라이트(깜빡임)가 도착 전에 끝남** — 목표에 완전히 정착한 *후* 깜빡여야 하는데, 스크롤 도중(출발 시점)에 깜빡임이 끝나버림.

## 근본 원인 (코드 조사 결과, origin/main 기준)

> 레이지로드 자체는 이미 처리됨 — 서버에 around-message 컨텍스트 엔드포인트(`GET /api/v1/channels/{channelId}/messages/{id}/context?limit=25`)가 있고, `useMessages.ts:157-185`가 점프 시 그 윈도우(before+target+after)를 불러와 `setMessages`로 교체한다. 따라서 "fetch 부재"가 아니라 **스크롤·하이라이트 타이밍/순서 결함**이다.

**증상 1 (멈춤) 원인:**
- 컨텍스트 윈도우 로드 완료로 `isLoading=false`가 되는 순간 **두 스크롤 effect가 동시 발동·경쟁**한다:
  - (A) "초기 로드 완료 시 하단 스크롤" effect — `MessageList.tsx:764-797`, deps `[isLoading, sorted.length, channelId]`. 3 rAF에 걸쳐 `scrollTop = scrollHeight`(맨 아래로).
  - (B) target-scroll effect — `MessageList.tsx:871-897`, `el.scrollIntoView({behavior:'smooth', block:'center'})`.
  - 둘 사이 조정이 없어 (A)가 이기면 맨 아래/중간에 멈춘다.
- target-scroll은 `scrollDedupeKey(targetMessageId, scrollNonce)`로 **1회만** 실행(`scrolledForTargetRef`). 요소가 아직 DOM에 없을 때 실행되면 toast 후 return하는데(`MessageList.tsx:877-882`), 이때 dedupe가 찍히면 요소 등장 후 재시도가 막힐 수 있다.
- `block:'center'`는 목표가 윈도우 끝(±25 가장자리)이면 물리적으로 가운데정렬 불가 → 경계에서 멈춤.

**증상 2 (하이라이트 타이밍) 원인:**
- 하이라이트를 **스크롤을 쏘는 같은 rAF 안에서** 켠다(`MessageList.tsx:884-891`) — 도착이 아니라 **출발 시점**.
- CSS `animate-highlight-flash`는 **2초 1회**(피크 ~0.5s, `globals.css:206-211`)인데 JS 게이트는 **4초**(`MESSAGE_HIGHLIGHT_DURATION_MS=4000`, `_lib.ts:396`)로 불일치. 부드러운 스크롤이 도착하기 전에 2초 애니메이션이 끝나버리고, 도착 후 재발화도 없다.

## 설계 (프론트만 — `MessageList.tsx` 중심 + `useMessages.ts` 소폭 + CSS)

### 도착 감지 방식: poll-until-stable (rAF)

scrollIntoView(smooth) 호출 후, **rAF 루프로 스크롤 컨테이너의 `scrollTop`을 감시**하다가 N프레임(예: 2~3) 동안 값이 안정되면 "도착"으로 판정한다. `scrollend` 이벤트(Safari 17.4+/구형 WebView 미지원)·IntersectionObserver(정착 감지 부정확) 대비 **브라우저·Capacitor WebView 무관하게 견고**. 무한 폴링 방지를 위해 **최대 타임아웃(예: 1.5s)** 가드를 둔다.

### Part 1 — 스크롤 race 제거 (증상 1)

- **`pendingJumpRef`(또는 상태) 도입**: 점프가 활성인 동안 (A) "하단 스크롤" effect가 **실행을 양보**하도록 가드한다(`if (pendingJumpRef.current) return;` 추가). 점프 도착(또는 타임아웃) 시 해제.
- **요소 등장까지 재시도**: target-scroll effect는 `sorted` 변화에 이미 재실행되므로, 컨텍스트 윈도우 로드로 목표 요소가 DOM에 들어오면 그때 스크롤한다. **요소가 없으면 dedupe를 찍지 않고 return**(다음 렌더에서 재시도). **도착 성공 시에만** dedupe + `pendingJumpRef` 해제.
- **윈도우 끝 케이스**: `block:'center'`가 불가능해도 scrollIntoView는 가능한 만큼 정렬하고, poll-until-stable이 "안정"을 감지하므로 멈춤이 아니라 정상 도착으로 처리된다(요소가 뷰 안에 있으면 OK).

### Part 2 — 하이라이트 도착 게이팅 (증상 2)

- scrollIntoView 후 **도착 감지(poll-until-stable) 콜백에서 하이라이트를 트리거**한다(출발 시점에서 분리).
- **CSS 애니메이션 시간과 JS 게이트를 일치**시킨다. 결정: JS `MESSAGE_HIGHLIGHT_DURATION_MS`를 CSS와 같은 값(또는 그 반대)으로 맞추고, 하이라이트는 **도착 후 1회 확실히 재생**(필요 시 클래스 토글 재적용으로 reflow 후 재시작).
- 즉시 점프(이미 로드된 가까운 메시지)도 동일 경로 — 도착이 즉시면 곧바로 하이라이트.

### 같은-id 재점프

- `useMessages` 컨텍스트 fetch effect deps(`[targetMessageId, channelId]`, `useMessages.ts:185`)에 **재점프 신호 반영** — 같은 `targetMessageId`로 다시 점프(`scrollNonce`만 증가) 시에도 필요하면 컨텍스트를 재확보하도록. (목표가 이미 로드돼 있으면 재fetch 불필요 — 요소 존재 시 바로 스크롤.)

## 컴포넌트 경계

- **도착 감지 헬퍼**: scrollIntoView + poll-until-stable + 타임아웃을 작은 함수/훅으로 분리(예: `scrollToElementAndWait(el, container, onArrive)`), MessageList에서 호출. 단위 추론·재사용 용이.
- **MessageList**: 점프 effect가 위 헬퍼를 사용하고, 하단-스크롤 effect는 `pendingJumpRef` 가드만 추가. 변경 최소.
- **useMessages**: 재점프 시 컨텍스트 재확보 dep 보정(소폭).

## 비범위

- 스레드 **답글(reply) id로의 직접 점프**: 컨텍스트 엔드포인트가 `threadId: null`로 top-level만 반환(`context/route.ts:77,83`)해 답글은 제외됨. 단 #318은 **부모 메시지**(top-level)로 점프하므로 이번 증상과 무관. 답글 직접 점프 지원은 별도 과제.
- permalink·검색·답장점프의 진입 UX 변경 없음(공유 파이프라인 수정의 수혜만).
- 무한/양방향 추가 페이지네이션 개편은 비범위(컨텍스트 ±25 윈도우 유지).

## 검증

- 단위 테스트로 외관 보장은 어려움. 도착 감지 헬퍼의 순수 로직(안정 판정·타임아웃)은 테스트 가능하면 단위 테스트.
- **런타임 검증(로컬/운영)**: (a) 로드된 가까운 메시지 점프 (b) **과거 미로드 메시지** 점프(컨텍스트 fetch→정착→하이라이트) (c) 윈도우 끝 메시지 (d) 같은 id 재점프 (e) **모바일** 각각에서 "목표에 정착 + 도착 후 깜빡임 1회"가 보이는가.
- 회귀: 일반 채널 입장 시 하단 스크롤(점프 없을 때)·신규 메시지 자동 스크롤이 그대로인가.
