# 내 활동(My Activity) 허브 전수 적대 감사 (2026-06-09)

> 멀티에이전트 워크플로우(42 에이전트, 8차원 병렬 발견 → 독립 검증) 결과.
> 33 발견 → 검증 후 24 확정 → dedup **17 이슈**. CRITICAL 0 · HIGH 4 · MEDIUM 6 · LOW 7.

## 시스템적 근본 원인 2가지
1. **read-state 3-소스 분기** — 멘션 LIST=USER/GROUP_MENTION `notif.isRead`, 스레드 LIST=THREAD_REPLY `notif.isRead`, DM LIST=`/unread lastReadAt`. 헤더 뱃지=`/unread(lastReadAt)`+`threads(isRead)`. 이 분기로 (a) 멘션이 display-name 본문 스캔으로 권위 `mention:userId` notif 대신 매칭→오탐/누락, (b) 허브에서 읽어도 이벤트 미발행+멘션 뱃지는 lastReadAt 기반이라 헤더 뱃지 즉시 감소 안 함, (c) 소켓/재연결 시 뱃지만 갱신 LIST stale.
2. **RightSidebarShell 모바일 fixed 90vw 드로어+백드롭**이 `hideHeader` 임베드에서도 강제 렌더돼 허브 풀스크린 push-nav를 깸(레이아웃·헤더가림·백버튼·백드롭 onClose 3중).

---

## 🔴 HIGH (4) — 보안/정합성, 런치 전 필수

### H1. 차단(blocked) 사용자 항목이 허브에서 전혀 숨겨지지 않음
- **파일**: useActivityFeed.ts; api/v1/mentions·activity/threads·dm/route.ts
- **내용**: 스펙(§159)+앱 전역 차단(단방향 메시지숨김) 위반. 허브 스택에 차단 필터 0건. 채널 메시지 라우트는 `userId notIn blockedUserIds`로 막는데 허브만 누출 → 차단한 B의 멘션/스레드답글/DM이 본문 preview로 노출. DM 근본원인은 `dm/route.ts` take:1 lastMessage가 차단 필터 없이 content 반환(허브+사이드바 공유).
- **수정**: 서버측 단일 차단 — mentions(message.userId notIn blocked), threads(root/reply 작성자), dm(차단 발신자 제외 최신 메시지 or 채널 제외). +클라 useActivityFeed/뱃지 보정.

### H2. 그룹/@all 멘션이 채널 접근 권한 미재검증 → 권한상실 비밀채널 본문 누출
- **파일**: api/v1/mentions/route.ts:46-66
- **내용**: user-mention 분기는 `accessibleChannelIds` 스코프하나 group-mention 분기는 Notification만 조회(권한 재검증 無). 비밀채널서 제거돼도(members DELETE가 알림 미삭제) 그 group/@all 멘션이 채널 content를 preview로 노출.
- **수정**: group-mention 분기에도 `message:{channelId:{in: accessibleChannelIds}}` 스코프.

### H3. 유저멘션 display-name 본문 스캔 → 타인 멘션 오탐 + 영구 미읽음/빈명 누출
- **파일**: api/v1/mentions/route.ts:30-43
- **내용**: `content contains '@'+userName`(insensitive substring)이라 (a) 이름 '김'이 '@김철수'에 매칭→타인 멘션 표시(notif join 미스→항상 unread), (b) 빈 이름이면 모든 @메시지 매칭, (c) 알림없는 멘션 영구 미읽음.
- **수정**: USER_MENTION **알림 기반**으로 전환(group 분기 미러), 풀텍스트 제거. accessibleChannelIds+deletedAt null 유지.

### H4. 모바일 스레드 RightSidebarShell 드로어가 허브 push-nav를 깸 (= Issue D 근본)
- **파일**: RightSidebarShell.tsx:62,66; ActivityHub.tsx; ActivityDetail.tsx; ChatPanel.tsx:171-174,909
- **내용**: ThreadPanel은 `hideHeader`여도 RightSidebarShell의 모바일 `백드롭 z-[60]` + `본체 fixed inset-y-0 right-0 z-[61] w-[90vw] max-w-sm`를 강제 렌더 → (a) 90vw 드로어+좌측 백드롭, (b) pane 헤더(뒤로/닫기)가 z-[61] 뒤로 가려 탭 불가, (c) 백드롭 탭 onClose 의미 불일치, (d) 안드로이드 하드웨어백이 ActivityHub 미등록이라 허브 전체 닫힘.
- **수정**: RightSidebarShell `embedded` prop(모바일 fixed/backdrop/inset/z off → `relative h-full w-full`), ThreadPanel `hideHeader` 시 자동 전달. +ActivityHub `pushBackHandler` 등록(pane3→setPane3(null), mobileDetail→false, else 위임).

---

## 🟡 MEDIUM (6)

### M1. 허브 읽음 후 헤더 뱃지 즉시 감소 안 함
markRead가 이벤트 미발행 + 멘션 뱃지는 `/unread lastReadAt` 기반이라 notif.isRead PATCH로 안 줌. **수정**: markRead 성공 후 `campfire:read-mentions-changed` dispatch(스레드 뱃지 즉시); 멘션 뱃지 괴리는 채널 lastReadAt 전진 or 뱃지를 isRead 기반 통일.

### M2. 열린 목록이 새 멘션/DM 소켓에 라이브 갱신 안 됨
useActivityFeed에 socket 미전달. 뱃지만 +1, 목록 stale. **수정**: ActivityHub→ActivityList→useActivityFeed로 socket+currentUserId 전달, `chat:message:received`(isMentionForUser/DM) → load().

### M3. 소켓 재연결 재동기화 없음
두 훅 모두 `connect` 핸들러 부재(sibling 훅엔 있음). **수정**: `socket.on('connect', load)` + visibilitychange.

### M4. 멀티클래스 시 현재 클래스 멘션 누락
/mentions가 classId 파라미터 없이 전역 take:50 후 클라 필터 → 타클래스 최신 50건이 페이지 채우면 현재 클래스 멘션 도달 불가. **수정**: 서버 classId 스코프(take 이전).

### M5. Promise.all all-or-nothing
한 소스(/dm·/unread) 실패가 전체 피드 죽임. **수정**: `Promise.allSettled` 소스별 디그레이드; fetchDms 내부 unread 실패도 디그레이드.

### M6. 멘션 타이틀 클릭(타채널)이 메시지 점프 잃고 채널 하단行
cross-channel 분기가 messageId 없이 router.push. **수정**: `onMentionNavigate`로 위임(AppShell pendingTarget 경로).

---

## 🟢 LOW (7)

- **L1**. 임베드 ChatPanel 2번째 useMessages → incoming 스레드답글에 `thread-replied` 2회 dispatch → 중복 fetch. **수정**: useMessages embedded 플래그로 메인만 dispatch or 디바운스.
- **L2**. 멘션 context 403이 `setFetchError` 안 함 → 잠금/오류UI 없이 빈채팅+입력. + resolveChannelMeta 미스 시 게이팅 우회. **수정**: loadContext !res.ok 시 setFetchError; item.channelType 보존 전달.
- **L3**. 스레드답글 멘션 타이틀(답글)↔행 선택(부모) 대상 불일치. **수정**: 타이틀을 `threadId ?? refMessageId`로.
- **L4**. 탭 a11y 미완(tablist aria-label·tab↔panel aria-controls·화살표 키). **수정**: ARIA tabs 패턴 완성.
- **L5**. '읽지않은' 필터 ON서 클릭 시 항목 즉시 사라짐(하이라이트 유실+점프). **수정**: 토글 켤 때 unread 키 세션 스냅샷 고정 or 선택 항목 예외.
- **L6**. 첫렌더 '활동 없음' 1프레임 깜빡(isLoading 초기 false). **수정**: `useState(true)`.
- **L7**. /unread·/activity/threads redundant `channel.findUnique`(메타 미전달). **수정**: 후보 메타를 canAccessChannelContent ctx.channel로 전달.

---

## 진행 계획
배치별 적대검증+런타임QA 후 머지/배포: **Batch1 HIGH(H1~H4)** → **Batch2 MEDIUM(M1~M6)** → **Batch3 LOW(L1~L7)**.
