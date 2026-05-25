# 앱 전체 버그 헌트 백로그 (Slack/Discord 수준 완성도)

> 루프 인계 문서. 오케스트레이터가 미완료 항목을 골라 implementer(worktree 격리)→통합검증→단계별 배포.
> 목표: 2026-05-25 18:00까지. 자동 머지+배포. **lounge(feature/lounge-map PR #266~#274 진행중)는 충돌 위험으로 제외.**
> 원칙: surgical만, 니트픽·신규기능 금지, 각 항목 **실제 코드 재확인 후** 수정(감사 오독 가능). 검증: typecheck+해당 eslint+관련 vitest.

## A. 클래스/채널 관리 (web)
- [x] A1(P0) CreateChannelModal 생성 중 submit 미disable → 더블탭 중복생성. onCreate가 void·await 안 함. `CreateChannelModal.tsx:158,504` (facb3a0)
- [x] A2(P0) useDeleteChannelCategory `.catch(()=>{})` 무음 + 확인UI를 async 전에 닫음 → 실패해도 모름. `useDeleteChannelCategory.ts:21`, `ChannelCategoryHeader.tsx:79` (facb3a0)
- [x] A3(P0) useUpdateChannelCategory 동일 무음 실패(중복 이름 등). `useUpdateChannelCategory.ts:31` (facb3a0)
- [x] A4(P0) DailyPopupTab load 실패 무음 → enabled=true 기본이라 빈 팝업 저장으로 기존 내용 삭제 위험. `tabs/DailyPopupTab.tsx:38` (facb3a0)
- [x] A5(P1) ChannelSettingsModal Enter가 공백이름이면 저장 안 하고 조용히 닫힘. `ChannelSettingsModal.tsx:103` (8ffec21)
- [x] A6(P1) MembersTab `canManageMember`에 'INSTRUCTOR' 하드코딩 → 실제 역할 미반영(매니저가 막힘). `tabs/MembersTab.tsx:109` (8ffec21)
- [x] A7(P1) GroupsTab 중첩 모달 Escape/focus trap 없음 → Escape가 부모 모달 닫음. `tabs/GroupsTab.tsx:262` (8ffec21)
- [x] A8(P1) ClassEmptyPlaceholder channelCount>0인데도 daily-popup fetch. `ClassEmptyPlaceholder.tsx:33` (8ffec21)
- [x] A9(P2) DailyPopupViewer 확인 버튼 in-flight disable 없음. `DailyPopupViewer.tsx:35` (8ffec21)
- [x] A10(P2) LoungeTab onClearCustomMap 실패해도 성공 토스트(서버 미반영). `tabs/LoungeTab.tsx:95` (lounge 관련이나 모달 탭이라 안전하면 처리, 아니면 skip) (facb3a0)

## B. 인증/라우팅/레이아웃 (web)
- [x] B1(P0) dead 링크 `/classes/[classId]/groups` → 404(해당 page 없음). GroupMentionPopup href를 `/c/{classId}/chat?settings=groups`로. `GroupMentionPopup.tsx:190` (14e0d6f)
- [x] B2(P1) AppShell `useSearchParams()` Suspense 경계 없음(빌드 경고/정적렌더 이탈). `(app)/layout.tsx`에서 AppShell을 Suspense로. `AppShell.tsx:45` (f785e9f)
- [x] B3(P1) 클래스 전환 레이스: init effect가 prevClassIdRef를 fetch 이후에 설정 → 동시 fetch 가능. 동기적으로 먼저 설정. `AppShell.tsx:405` (f785e9f)
- [x] B4(P1) login 성공 시 push+refresh 연속 호출(중복 라운드트립/플래시). refresh 제거. `login/page.tsx:50` (14e0d6f)
- [x] B5(P2) login isLoading 성공 시 미reset(뒤로가기 시 버튼 영구 disable). `login/page.tsx:50` (14e0d6f)
- [x] B6(P2) login aria-invalid 두 입력 공유(한쪽만 틀려도 둘 다 invalid). `login/page.tsx:94,111` (14e0d6f)
- [x] B7(P2) 미등록 사용자 home에서 `/login` redirect → 인증돼 있으면 무한 리다이렉트 위험. `app/page.tsx:17` (재확인 필수) (14e0d6f)
- [x] B8(P2) dead route `channels/channels/[classId]/[channelId]/page.tsx` 정리.  (e1f3ace)

## C. 관리자 앱 (apps/admin)
- [x] C1(P0) cron-jobs fetch 경로가 `/api/v1/admin/cron-jobs`(basePath /admin 누락) → 운영 404. `/admin/api/...`로. `cron-jobs/page.tsx:66`, `cron-jobs/[name]/page.tsx:39` (c6f2940)
- [x] C2(P0) recordings load 실패 무음(빈 테이블). 에러 배너. `recordings/page.tsx:65,77` (c6f2940)
- [x] C3(P0) load-test 중지(DELETE) 확인 없이 즉시. ConfirmDialog. `load-test/_components/RunningJobsTable.tsx:46` (c6f2940)
- [x] C4(P1) recordings abort/delete in-flight disable 없음(중복요청). `recordings/page.tsx:86,102` (181ca5e)
- [x] C5(P1) classes clone/archive-toggle 확인없음+archive 실패 무음. `classes/page.tsx:82,99` (181ca5e)
- [x] C6(P1) users 생성 모달 `<form>` 아님 → Enter 미전송. form 래핑+native 검증. `users/page.tsx:326` (181ca5e)
- [x] C7(P1) class-detail 역할 select 변경 즉시 PATCH(오선택 위험). `classes/[classId]/page.tsx:461` (181ca5e)
- [x] C8(P1) class-detail activity 로드 실패 시 "불러오는 중…" 영구. 에러상태. `classes/[classId]/page.tsx:514` (181ca5e)
- [x] C9(P2) DataTable 데이터 변경 시 page 미reset. `components/DataTable.tsx:42` (181ca5e)
- [x] C10(P2) cron 상세 로딩 스켈레톤 없이 "없음" 깜빡. `cron-jobs/[name]/page.tsx:96` (c6f2940)
- [x] C11(P2) server-health refresh 폴링 중 미disable(동시 fetch). `server-health/page.tsx:364` (c6f2940)
- [x] C12(P2) broadcast confirm 더블서밋 가능(sending 늦게 set). `broadcast/page.tsx:296` (c6f2940)
- [x] C13(P2) cron history duration 원시 ms 표기. `cron-jobs/[name]/page.tsx:114` (c6f2940)

## D. 공용 UI / 카메라 / 파일 (web)
- [x] D1(P0) 카메라 캡처 black-frame(play() 후 즉시 draw, 프레임 미대기). rAF/requestVideoFrameCallback 대기. `useCameraCapture.ts:57` (camera)
- [x] D2(P0) useCamera getUserMedia에 deviceId+facingMode 동시 → 모바일 OverconstrainedError/엉뚱 카메라. facingMode 제거. `useCamera.ts:26` (camera)
- [x] D3(P1) Toast `slideIn` 애니메이션 미정의(무애니). 기존 animate-fade-in 사용 or keyframe 정의. `Toast.tsx:59` (d593a86)
- [x] D4(P1) UserProfilePopup 동적 gradient 클래스 purge됨(배너 투명). 정적 맵/safelist. `UserProfilePopup.tsx:42` (d593a86)
- [x] D5(P1) 카메라 기기전환 50ms 타이머 vs stream stop 레이스. stop 완료 후 재시작. `CameraDeviceMenu.tsx:52` (e1f3ace)
- [~] D6 useCamera 에러 분류 — **deferred**: CameraPermissionState 타입+UI+테스트 cascade(스코프 초과).
- [x] D7(P1) media-settings/pip-position 직접 localStorage(래퍼 미사용, CONVENTIONS 7.3). safeLocalStorage. `media-settings.ts:62,79`, `pip-position.ts:15` (e1f3ace)
- [x] D8(P1) Lightbox role=dialog/aria-modal/focus trap 없음. `Lightbox.tsx:49` (d593a86)
- [x] D9(P2) Toast 동일 ms id 충돌(둘 다 제거됨). uuid/counter. `Toast.tsx:28` (d593a86)
- [x] D10(P2) FileAttachment 이미지 onError 폴백 없음(깨진 아이콘). `FileAttachment.tsx:47` (camera)
- [x] D11(P2) CameraPiP 초기 위치 useLayoutEffect로(offsetWidth 0). `CameraPiP.tsx:89` (camera)
- [x] D12(P2) DailyPopupViewer/PermissionErrorOverlay role/focus 없음.  (camera)

## 진행 로그
- 10:05 4영역 감사 → 백로그.
- 10:30 batch1: A1~A4·C1~C3·D1/D2. D6 deferred.
- 11:00 batch2: B1~B7·C4~C9·D3/D4/D8/D9/D10.
- 11:30 batch3: A5~A9·C10~C13·D5/D7/D11/D12·B8. **A10(lounge) skip, D6 deferred 외 백로그 전부 소진.**

## 2차 라운드 (미감사 영역)
### P0
- [x] R2-1 DeviceDropdown selectDevice가 `setMicrophoneEnabled(true)` 강제 → 음소거 상태인데 기기선택 시 무단 언뮤트. `features/livekit/components/DeviceDropdown.tsx:25` (395fee8)
- [x] R2-2 DeviceDropdown devicechange 리스너 없음 → 세션 중 기기 추가 미반영. `DeviceDropdown.tsx:12` (395fee8)
- [x] R2-3 DeviceDropdown enable 비동기 후 stale 트랙에 setDeviceId(무음실패) → switchActiveDevice/await 후 재취득. `DeviceDropdown.tsx:26` (395fee8)
- [x] R2-4 DM 생성 handleStartDm 에러/로딩 가드 없음(무음 실패·중복요청). `ChatSidebar.tsx:151` (2e05943)
- [x] R2-5 (보안) reactions GET 채널 접근검사 누락 → 비공개/타DM 메시지 리액션·반응자 이름 열람 가능. POST와 동일 게이트 추가. `api/v1/messages/[messageId]/reactions/route.ts:79` (e92347f)
### P1
- [x] R2-6 DM 딥링크가 목록에 없으면(숨김 DM) dmChannelInfo null → 입력 비활성·안내 없음. 채널 직접 fetch 폴백/빈상태. `AppShell.tsx:487` (2e05943)
- [x] R2-7 AutoMessageEditor channelId dep 루프(선택 덮어쓰기) + 중첩모달 ESC가 부모 닫음. `components/ui/ClassSettingsModal/tabs/AutoMessagesTab/AutoMessageEditor.tsx:56,93` (788beea)
- [x] R2-8 ColorTab 저장 실패 시 낙관적 색상 롤백 안 됨. `components/ui/ClassSettingsModal/tabs/ColorTab.tsx:22` (8731ceb)
- [x] R2-9 LoungeTab 업로드 중 Save 미disable(업로드 전 URL로 저장). `components/ui/ClassSettingsModal/tabs/LoungeTab.tsx:182` (8377cf5)
- [x] R2-10 MediaSettingsModal 카메라 프리뷰 스트림 cleanup 레이스(이전 스트림 미정지). per-effect 로컬 참조. `components/ui/MediaSettingsModal.tsx:142` (aff971a)
- [x] R2-11 messages POST attachment fileSize 음수 허용. `Math.max(...,0)` 클램프. `channels/[channelId]/messages/route.ts:209` (e92347f)
- [~] R2-D1 lounge-chat 라우트 withErrorHandler 미적용 — **deferred**(lounge 영역+핸들러 시그너처 변경, same-origin 스모크 필요).

## 3차 라운드 (미감사: 음성채널·실시간/알림·파일/프로필)
> 감사 3건 병렬. 각 항목 구현 전 실제 코드 재확인(감사 오독 多 — R3-1 P0가 오독이었음).
- [~] R3-1 (P0주장) useVoiceChannel join 시 `res.json()` 이중호출 — **오독, 버그 아님**: 214(에러)와 226(성공)은 상호배타 경로라 각 1회만 호출.
### P1
- [x] R3-2 ScreenShareStage 자동선택 effect dep에 viewingSid 누락(stale) → 다른 공유 선택 시 엉뚱한 공유로 자동전환 가능. `features/voice/components/ScreenShareStage.tsx:95-101` (3d192e0)
- [x] R3-3 ProfileSettingsModal 아바타 업로드 중 Save 미disable → 업로드 전 stale URL(null)로 PATCH; ESC가 부모 프로필 팝업까지 닫음. `components/ui/ProfileSettingsModal.tsx:83-119,44,302` (c03f55d)
- [x] R3-4 DailyPopupTab 이미지 업로드 중 Save 인터록 없음 → 업로드 전 직렬화로 이미지 유실. `components/ui/ClassSettingsModal/tabs/DailyPopupTab.tsx:63-74` (c03f55d)
- [x] R3-6 useThreadReplyNotifications fetchedRef 1회성 → 재연결/포커스 후 미갱신(stale 배지). connect 리스너로 resync. `hooks/useThreadReplyNotifications.ts:44` (8fa4d1a)
- [x] R3-7 useUnreadCounts 핸들러 stale closure(채널전환 16ms 윈도우 +1 오집계). activeChannelIdRef로 동기참조. `hooks/useUnreadCounts.ts:57-68` (8fa4d1a)
### P2
- [x] R3-5 GeneralTab 브랜딩 업로드 중 Save 미disable → stale URL 덮어쓰기. `components/ui/ClassSettingsModal/tabs/GeneralTab.tsx:28-60,168` (c03f55d)
- [x] R3-8 useMessages 재연결 자동재시도 리스너 effect dep에 socket 누락 → 소켓 교체 시 미등록(재시도 안됨). `hooks/useMessages.ts:654` (8fa4d1a)
- [x] R3-9 NotificationInbox hasUnread가 mentions 미포함 → 멘션만 안읽음일 때 '모두 읽음' 버튼 숨김. `NotificationInbox.tsx:96` (8fa4d1a)

## 진행 로그(2차)
- 11:16 2차 감사 → 백로그.
- 11:30 2차 batch1: R2-1/2/3(livekit)·R2-4/6(DM)·R2-5(보안)/R2-11(api). #329 배포 health 통과.
- 11:38 2차 batch2: R2-7~10(설정탭). #330 머지(R3와 묶어 배포 예정).
- 11:45 3차 감사(음성·실시간·파일/프로필) → R3 백로그. R3-1 P0 오독 기각.

## 4차 라운드 (미감사: 강의 영상룸)
> 감사 1건. HIGH 컨피던스만 채택. 구현 전 실제 코드 재확인.
- [x] R4-1(P1) VideoRoom 마이크/카메라 토글 async 미처리(unhandled rejection·실패 무피드백) → 권한철회/기기점유 시 사용자 모름. catch+toast. `VideoRoom.tsx:1063,1077,1567,1574` (5fbc184)
- [x] R4-2(P2) FocusedAside useMemo 내부에서 lastSeenRef.delete() 부수효과(React purity 위반, StrictMode/Concurrent서 최근발화자 사라짐). delete를 기존 effect로 이동. `FocusedAside.tsx:131` (9decb9a)
- [x] R4-3(P2) VideoRoom ViewerBanner.handleSwitch window.confirm(탭 프리즈·iframe서 무동작). 동일파일 ConfirmDialog 패턴으로 — 작은 변경이면 적용, 대규모면 보류. `VideoRoom.tsx:455` (5fbc184)

## 5차 라운드 (미감사: 서버 API 접근제어 + 검색/멤버 플로우)
> 감사 2건. HIGH만 채택. 구현 전 실제 코드 재확인(특히 서버 게이트는 sibling/wrapper 확인).
### 서버 API (보안)
- [x] R5-1(P1,보안) voice participants GET 접근검사 누락 → 비공개 음성채널 참가자(이름/아바타) 비멤버 열람(IDOR). join POST와 동일 게이트(enrollment+private면 channelMember) 추가. `api/v1/voice/[channelId]/participants/route.ts:6-28` (7fe34a7)
- [x] R5-2(P2,보안) messages PATCH/DELETE 채널접근/enrollment 미검사 → 클래스 이탈자가 보유 messageId로 옛 메시지 수정/삭제 가능. channel messages 핸들러처럼 enrollment 검사 추가. `api/v1/messages/[messageId]/route.ts:7-47,49-86` (7fe34a7)
### 클라이언트
- [x] R5-3(P1) SearchModal setIsSearching(false)가 catch 밖 → AbortError 조기 return 시 스피너 영구. finally(+aborted 가드)로 이동. `SearchModal.tsx:134-138` (e1e3b20)
- [x] R5-4(P1) MembersTab reload가 search 의존으로 매 키입력 fetch(디바운스/취소 없음) → out-of-order로 stale 결과 덮어쓰기. 디바운스+AbortController. `tabs/MembersTab.tsx:36-48` (e1e3b20)
- [x] R5-5(P2) MemberPanel closeActionMenu가 kickConfirm 미리셋 → 동일유저 재타겟 시 첫클릭 가드 건너뜀(즉시 확인UI). closeActionMenu에 setKickConfirm(null). `MemberPanel.tsx:258-264` (e1e3b20)


## 진행 로그(3·4·5차)
- 11:43 3차 batch(R3-2~9) → #331. 11:49 4차(R4-1/2/3) → #332.
- 11:57 5차 batch(R5-1~5): 음성참가자·메시지 접근제어(보안)·검색/멤버. #330+#331 배포 health 통과. R4+R5 묶어 배포 예정.
## 6차 라운드 (미감사: 소켓 재연결 복원력 + 녹화/admin 잔여)
> 감사 2건. HIGH만. 구현 전 실제 코드 재확인.
### 소켓 재연결
- [x] R6-1(P1) useClassRoom class:room:join 재연결 시 미재발신 → 재연결 후 breakout 이벤트 전부 유실(reload 전까지). connect 리스너로 재join. `hooks/useClassRoom.ts:14-20` (ffb6e75)
- [x] R6-2(P1) usePresence 재연결 후 presenceMap stale(드롭 중 오프라인된 유저가 계속 온라인). connect 시 맵 클리어+재스냅샷. **단 서버가 reconnect 시 presence:initial 재전송함을 확인 후 적용(아니면 전원오프라인 회귀)**. `hooks/usePresence.ts:17-53` (ffb6e75)
### admin
- [x] R6-3(P2) admin recordings handlePreview: getDownloadUrl null(프리사인 실패) 시 모달 조용히 닫힘·피드백 없음. null 가드+에러 토스트. `recordings/page.tsx:149-155` (726a940)
- [x] R6-4(P2) admin load-test 중지 버튼 in-flight disable 없음 → 폴링 전 더블클릭 시 중복 DELETE. stoppingId 추적+disable. `load-test/_components/RunningJobsTable.tsx:46-79` (726a940)

- 12:05 6차 batch(R6-1~4): 소켓 재연결(클래스룸·presence)·admin(녹화프리뷰·부하테스트). R6-2는 서버 presence:initial 매connect 재전송 확인 후 맵교체 방식.
## 7차 라운드 (미감사: 서버 write 정합/검증 + 에디터/날짜)
> 감사 2건. HIGH·P1↑만. 구현 전 실제 코드 재확인. (8차 시도의 결과지만 백로그 키는 R7)
- [x] R7-1(P1) users/me PATCH statusEmoji 길이검증 누락(DB VarChar(10)) → 10자 초과 시 500/멀티바이트 손상. statusMessage(>50 가드)처럼 >10 가드. `api/v1/users/me/route.ts:118-119` (9058cfa)
- [x] R7-2(P1) 봇 유저 2단계 생성(user.create→classBot.create) 비-트랜잭션 → 중도 실패/동시요청 시 고아 BOT User. $transaction 래핑. `api/v1/classes/[classId]/auto-messages/route.ts:100-109`, `api/v1/classes/[classId]/bot/route.ts:66-79` (9058cfa)
- [x] R7-3(P1) ChatInput가 await send 前 clearDraft → 서버 2000자 거부 시 작성내용 영구 손실. clearContent/clearDraft/setFiles를 send 성공 後로 이동. + UI 상한(4000)/경고(3500)를 서버 ABSOLUTE_MAX_MESSAGE_LENGTH(2000)에 정렬. `ChatInput.tsx:516-525`, `lib/system-settings.ts:5` (f81fd97)

- 12:50 7차 batch(R7-1~3): statusEmoji 길이검증·봇유저 트랜잭션·전송실패 작성내용 손실방지+글자수 서버정렬. 실P1 3건.
## 8차 라운드 (미감사: 업로드 서버검증 + 봇/공개 엔드포인트)
> 감사 2건. HIGH·P1↑(보안)만. 백로그 키 R8.
- [x] R8-1(P1,보안) 메시지/스레드 첨부 url이 신뢰 도메인 검증 없이 저장(`new URL()` 형식체크만) → 외부 URL 주입으로 전 클래스원 IP/지문 수집(img src)·피싱 다운로드카드. **env.oci 기반 정확한 prefix + 로컬 `/uploads/` 화이트리스트**(단순 endsWith .oraclecloud.com은 타 테넌트 스푸핑). `channels/[channelId]/messages/route.ts:206`, `messages/[messageId]/thread/route.ts:187` (69937d5)
- [x] R8-2(P1,보안) bot/send가 ANNOUNCEMENT 채널 쓰기 역할제한 미적용 → STUDENT급 봇키로 공지 작성(사람 경로는 관리역할 강제). 사람 경로와 동일 역할게이트 미러(관리역할 봇은 허용). `bot/send/route.ts:43-62` (b88521a)

- 13:10 8차 batch(R8-1/2): 첨부 url 신뢰도메인 화이트리스트·봇 공지채널 역할제한. 실 P1 보안 2건.
## 9차 라운드 (미감사: apps/api HTTP + 잔여 web API 라이프사이클)
> 감사 2건. apps/api HTTP는 클린(P1 없음, terraform 3001 포트룰은 docker 미노출=죽은 룰, 위생debt만). web API 권한상승 2건. 백로그 키 R9.
- [x] R9-1(P1,보안) classes/[classId]/members DELETE(body형 {userId})가 대상 관리역할 가드 누락 → 매니저/조교가 강사 강퇴 가능. sibling DELETE /members/[userId](:48)엔 `isManagementRole(target.role)→403` 존재. 동일 가드 추가. `classes/[classId]/members/route.ts:201-243` (d7ee11c)
- [x] R9-2(P1,보안) livekit/participant/_auth requireModerationOver가 viewer suffix 포함 raw identity로 user.findUnique → null로 보호 우회 → 매니저가 강사(viewer mode) mute/remove 가능. parseUserId(identity)로 파싱 후 조회. `livekit/participant/_auth.ts:32-64`(mute/lower-hand 소비). **livekit 디렉터리지만 token/webhook 아닌 모더레이션 권한 로직 — 신중 검증.** (aa0ccad)

- 13:25 9차 batch(R9-1/2): 멤버삭제 대상역할 가드·라이브킷 모더레이션 viewer identity 파싱. 실 P1 권한상승 2건. apps/api HTTP 클린.