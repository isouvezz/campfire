# 채팅 Tier 1 Quick Wins Spec

> 작성일 2026-05-23. 전수조사(`docs/superpowers/2026-05-23-chat-enhancement-audit.md`)의 Tier 1
> 8개 항목을 구현한다. 모두 **DB 마이그레이션 없음**, 소켓 코어 핸들러 미접촉. 대부분 프론트엔드 +
> 읽음 API 1건 확장. 50~100명 클래스의 일상 사용성·정합성 개선이 목표.

## 확정 설계 결정
- **DND 억제 범위**: 본인 상태가 `dnd`이면 **알림음 + 브라우저 알림만** 억제. unread 카운트·사이드바 뱃지는 유지.
- **서식 툴바 버튼 세트**: 굵게 · 기울임 · 취소선 · 인라인 코드 · 링크 · 글머리표 리스트 · 번호 리스트.

## 범위 (8개 항목)

### Q1. 재연결 시 수신 메시지 리싱크
**문제**: 소켓 `connect` 핸들러는 실패한 본인 메시지 재전송만 한다(`useMessages.ts:573-585`). 끊긴 동안 타인이 보낸 메시지는 채널 재진입 전까지 누락.
**설계**: `useMessages`에서 소켓 `connect` 수신 시, 현재 열린 채널(`lastLoadedChannelRef`)의 최근 메시지를 refetch해 기존 state와 병합(id dedup, 낙관/실패 메시지 보존). 사이드바 unread는 `useUnreadCounts`가 이미 reconnect 시 재조회하므로 변경하지 않는다.
**주의**: refetch 결과 병합 시 optimistic(temp)·failed 메시지를 덮어쓰지 않도록 id 기준 머지.

### Q2. 사이드바 음소거 표시
**문제**: 음소거(`isChannelMuted`, localStorage)가 사이드바에 미표시 — 음소거 채널도 빨간 unread 뱃지가 떠 혼란(`ChatSidebar.tsx` SortableChannelItem).
**설계**: SortableChannelItem에서 `isChannelMuted(channelId)` 읽어 (1) 🔕(BellOff) 아이콘 표시, (2) 채널명 흐리게(text-zinc-500), (3) 빨간 unread 뱃지를 흐린 회색으로 대체(카운트는 표시). mute 토글 변경 시 리렌더되도록 기존 mute 이벤트/상태 구독.

### Q3. 새 DM 작성 버튼
**문제**: DM 섹션은 기존 대화만 나열 — 시작은 메시지의 프로필 팝업 경유만 가능(`ChatSidebar.tsx` DM 섹션).
**설계**: "다이렉트 메시지" 헤더에 `+` 버튼 → 유저 검색 피커 모달/팝오버(기존 `/api/v1/users/search` 재사용) → 선택 시 `POST /api/v1/dm`(targetUserId, 멱등) → 반환된 DM 채널로 이동. 자기 자신 제외.

### Q4. DND 알림 억제
**문제**: DND는 상태 색상만 바꿀 뿐 소리·알림 그대로(`UserStatusPopup`, `notification-sound.ts`, `browser-notification.ts`).
**설계**: 본인 현재 상태가 `dnd`인지 판정하는 헬퍼를 호출처에 주입. `playNotificationSound()` 및 `showBrowserNotification()` 진입부에서 `dnd`면 early-return. 본인 상태 소스는 presence(소켓) 또는 status store. unread 카운트·뱃지는 변경하지 않는다.

### Q5. 읽지 않음으로 표시
**문제**: `markAsRead`만 존재(`useUnreadCounts`, `/api/v1/channels/[id]/read`) — "나중에 다시 보기" 동선 부재.
**설계**: 메시지 호버 메뉴(데스크톱)에 "읽지 않음으로 표시" 추가. 클릭 시 read API를 확장 호출 — 대상 메시지 **직전** 메시지를 마지막 읽음으로 설정(대상부터 unread). API: `POST /api/v1/channels/[id]/read`가 body에 `{ before?: messageId }` 또는 별도 endpoint를 받아 `lastReadAt`을 대상 직전 시각으로 설정. 로컬 unread 카운트도 즉시 보정. (ChannelReadState 기존 모델, 마이그레이션 X)

### Q6. 첫 안 읽은 메시지로 이동
**문제**: NEW 구분선만 있고 비대화형(`MessageList.tsx:616-621`), 스크롤 버튼은 최하단으로만 이동.
**설계**: 채널에 unread가 있으면(`seenBoundaryRef`/`newLineAfterMsgId` 기준) 메시지 영역 상단에 배너 버튼 "읽지 않은 메시지로 이동" 표시 → 첫 안읽음 메시지로 `scrollIntoView`. 모두 읽으면 배너 숨김.

### Q7. 컴포저 서식 툴바
**문제**: 서식이 단축키 전용, 버튼 없음 — 비개발자 학생 발견성 0(`ChatInput.tsx:531-589`).
**설계**: EditorContent 위(또는 하단 액션바 옆)에 툴바 버튼 추가: 굵게/기울임/취소선/인라인코드/링크/글머리표/번호리스트. 각 버튼 `editor.chain().focus().toggleBold()` 등, 활성 상태 하이라이트(`editor.isActive('bold')`). 링크는 선택 텍스트에 URL 프롬프트.

### Q8. 검색 개선
**문제**: 결과 수·키보드 네비 없음, 작성자 필터 미노출(`SearchModal.tsx`; API `userId` 지원 `search/route.ts:38`).
**설계**: (1) 결과 헤더에 "N개 결과" 표시, (2) ↑/↓로 결과 이동·Enter로 점프·Esc 닫기, (3) 고급 필터에 작성자 검색 입력(유저 autocomplete) → `userId` 쿼리 전달.

## 테스트
- **Q5 read API**(vitest): `before` 지정 시 `lastReadAt`이 대상 직전 시각으로 설정되는지, 권한.
- **Q1 병합 로직**: refetch 결과와 기존(optimistic/failed 포함) 머지 시 dedup·보존 — 가능하면 순수 함수로 추출해 단위 테스트.
- **Q2 음소거 렌더**(컴포넌트): 음소거 채널에 🔕 + 뱃지 억제.
- **Q8 작성자 필터**(컴포넌트/단위): userId가 쿼리에 포함.
- 나머지(Q3·Q4·Q6·Q7)는 런타임(chrome-devtools) 검증.

## 비범위 (YAGNI)
- Tier 2/3 항목(구조적 답글, 리치 편집, 멘션 뱃지, 퀵스위처, 웹푸시, 슬래시커맨드, 북마크 등) — 별도 사이클.
- 서버 동기화 알림 설정(음소거 기기 간 동기화) — Tier 3(L2). Q2/Q4는 기존 localStorage 기반 유지.

## 영향 / 주의
- 마이그레이션 없음. 소켓 코어 핸들러(`apps/api/src/socket`) 미수정 — Q1은 클라이언트 refetch만.
- Q5는 `/channels/[id]/read` 동작 확장 — 기존 markAsRead 호출과 호환 유지(기본 동작 불변, `before` 옵션 추가).
- 활동/체류(dwell/activity) 데이터와 무관.
