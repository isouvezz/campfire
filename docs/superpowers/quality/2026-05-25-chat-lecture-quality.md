# 채팅/강의 품질 개선 백로그 (Slack/Discord 수준)

> **루프 인계 문서.** 오케스트레이터(팀 리드)가 이 문서를 읽고 미완료 항목을 골라
> implementer→reviewer→verify→commit 루프를 돈다. 항목 완료 시 `[x]` + 커밋 SHA 기재.
> 목표: 2026-05-25 11:00까지. 작업 브랜치: `quality/2026-05-25-chat-lecture`.

**원칙**: 불필요한 신규 시스템 추가 금지. 기존 기능을 Slack/Discord 수준으로 다듬는 surgical 개선만.
각 항목은 구현 전 **실제 코드로 버그 재확인**(감사가 오독했을 수 있음). 검증: `pnpm --filter @campfire/web typecheck` + 해당 lint + 관련 test.

---

## P0 — 버그/잔재/미완성 (최우선)

### 채팅 — 메시지
- [x] M1 삭제 성공 토스트를 서버 ack 콜백으로 이동(실패 시 에러+복원). (c947df0)
- [x] M2 스레드 답글 편집 멀티라인 `<textarea>`. (b62f39f)
- [x] M3 스레드 상대시간 공유 `formatRelativeTime` 재사용. (b62f39f)
- [x] M4 첫 리액션 낙관적 즉시 표시. (c947df0)
- [x] M5 리액션 툴팁 본인 토글 후에도 이름 유지(currentUserName 배선). (c947df0)
- [x] M6 `(수정됨)` 본문 뒤 인라인. (c947df0)

### 채팅 — 컴포저
- [x] C1 전송버튼 disabled 기준 일관화. (08889d5)
- [x] C2 classId 로딩 중 `@` 팝업에 '불러오는 중' 표시. (08889d5)
- [x] C3 링크 삽입 인라인 popover. (08889d5)
- [x] C4 파일 에러 인라인 텍스트. (08889d5)
- [x] C6 DM placeholder 공백 제거. (08889d5)
- [x] C7 `safeLocalStorage` 래퍼 신설(`lib/storage.ts`)+적용. (5e7ca16)
- [x] C5 감사 오독 — `EmojiPicker.tsx`는 ThreadPanel/MessageList에서 사용 중(무변경).

### 채팅 — 네비/실시간
- [x] N1 검증 결과 **버그 아님** — messages 배열이 최신순(desc)이라 `[0]`=최신, 이미 정상. (무변경)
- [x] N2 알림함 개인 멘션도 안읽음 처리(`isGroup &&` 제거). (c8777d3)
- [x] N3 blur/unmount 시 typing:stop 발신(emitTypingStop). (08889d5)
- [x] N4 검색 점프 실패 시 graceful 토스트(컨텍스트 fetch는 기존 존재). (c947df0)

### 강의(영상)
- [x] V1 발언 링 잘림 수정(overflow-hidden을 video 내부로). (c4ac4b9)
- [x] V2 모바일 MoreActions에 화면공유 추가. (c9a1f50)
- [x] V3 ConnectionBanner 정상 흐름으로 변경(겹침 제거). (c4ac4b9)
- [x] V4 RaisedHandsPanel 항상 표시(`!participantsOpen` 제거). (c4ac4b9)

---

## P1 — Slack/Discord에 있고 기대되는 동작

### 채팅
- [~] P1-1 멘션 배지 — **deferred**: 멘션 카운트가 DB/API/소켓에 없어 백엔드 변경 필요(클라 only 불가).
- [x] P1-2 접힌 카테고리 unread 합계 배지. (562c333)
- [x] P1-3 멘션·DM 위주 브라우저 알림(일반 채널 메시지 OS알림 억제, 맥락 타이틀). (a2bd0c4)
- [x] P1-4 unread divider 초기 auto-scroll에서 안 사라지게 유지. (7198844)
- [x] P1-5 스레드 cursor load-more('이전 답글 더 보기'). (a23e9ac)
- [x] P1-6 검증 결과 **정상** — 서버가 `socket.to()`로 sender 제외 broadcast라 이중증가 없음. (무변경)
- [x] P1-7 새 메시지 인디케이터 스크롤 밖 absolute pill로 이동. (7198844)
- [x] P1-8 **이미 구현됨**(`useAutoIdle` 5분, 5290f89). (무변경)
- [x] P1-9 DM 섹션 항상 표시 + 새 메시지(+) 검색 진입점. (562c333)

### 강의(영상)
- [x] P1-V1 focus 사이드바에 전체 참가자 4순위 추가(우선순위 유지). (1c98b29)
- [~] P1-V2 스피커 선택 — **deferred**: setSinkId가 RoomAudioRenderer DOM audio에 직접 필요+브라우저 편차(Firefox 미지원). 비자명.
- [x] P1-V3 REC 배지(RecordingStatusChanged) 표시. 시작/중지는 **deferred**(정책상 강사 수동녹화 불허, admin emergency-stop만). (3c2e727)
- [x] P1-V4 mute-all/remove window.confirm→ConfirmDialog 모달. (3c2e727)
- [x] P1-V5 LiveKit ParticipantTile이 이미 이름 메타바 렌더(무변경 확인).
- [x] P1-V6 화면공유 타일 'OOO님의 화면' 라벨. (6143236)

---

## P2 — 폴리시 (시간 남으면)
- [x] 마크다운 h1~h6 채팅용 크기 오버라이드. (5037826)
- [x] 전송 중 send 버튼 스피너(Loader2). (82a037a)
- [x] 코드블록 언어 선택기 — 이미 CodeBlockView에 존재(무변경).
- [x] 멤버패널 stale-while-revalidate 캐시(깜빡임 제거). (d60d63e)
- [x] 영상 솔로 상태 '대기 중' 안내 배너. (e3bfed8)
- [x] 모바일 리액션 picker를 MoreActions에 추가. (e3bfed8)
- [x] ConnectionBanner role=status aria-live. (e3bfed8)
- [x] BreakoutPanel 비활성(Phase1, WIP) 주석 명시 — dead code 아님. (1e01e95)
- [~] 이모지 인라인 자동완성 — **deferred**: tiptap Suggestion 신규 시스템(폴리시 범위 초과). 전송 시 치환은 유지.

---

## 2차 감사 (R2) — 1차에서 놓친 실제 갭

### R2 P0 (버그/데이터정합/무음실패/접근성 차단)
- [x] R-1(MessageList) hover 툴바 group-focus-within. (feccfd7) / ThreadPanel은 R-5에서.
- [x] R-2 아이콘 버튼 aria-label + 편집 textarea aria-label. (feccfd7)
- [x] R-3 오프라인 edit/delete REST fallback(실패시 롤백+토스트). (ce68918)
- [x] R-4 edit 실패 에러 토스트. (ce68918)
- [x] R-5 스레드 답글/편집/삭제 실패 토스트 + 키보드 접근(focus-within/aria). (e42cd15)
- [x] R-6 pin 버튼 in-flight disabled. (feccfd7)
- [x] R-7 background refresh 낙관적/실패 메시지 보존. (ce68918)
- [x] R-8 LinkPreview URL useMemo. (feccfd7)

### R2 P1 (에러/빈상태·모바일·접근성)
- [x] R-9 SearchModal(11b250f)+MemberPanel(26715b0) 에러상태. 남음: NotificationInbox.
- [x] R-10 검색모달 반응형(top-max·max-h-90dvh·flex 스크롤). (11b250f)
- [x] R-11 SearchModal(11b250f)+MemberPanel 메뉴(26715b0). 남음: ParticipantMenu·이모지 picker.
- [x] R-12 MemberItem button 시맨틱 + 검색 aria-label. (26715b0)
- [x] R-13 리액션 aria-pressed·aria-label. (e8719aa)
- [x] R-14 ConfirmDialog aria-labelledby+Escape+포커스. (144996d)
- [x] R-15 모바일 드로어 safe-area(터치 fall-through는 기존 backdrop 차단). (09b9fd7)
- [x] R-16 소켓 auth 콜백 fresh 토큰. (93dc990)

### R2 deferred (큰 변경 — 회귀위험, 별도 검토)
- [~] R-D1 MessageList 가상화 부재(장시간 세션 1000+ DOM). react-window 도입은 회귀위험 큰 대공사 → 별도 스펙 필요.
- [~] R-D2 영상 per-tile 구독 다수(ParticipantStatusOverlay 리스너/ParticipantsPanel per-row hook/useTracks 중복)를 useParticipantEvents로 중앙화 — 구조 리팩터, 별도 검토. (단 FocusedAside Tile memo·VideoParticipants sort useMemo 같은 surgical 건은 R2에서 가능)

## 진행 로그
- 2026-05-25 00:30 감사 완료(4영역 병렬), 백로그 작성. 루프 시작.
- 00:38 batch1: M2/M3/V1/V3/V4 (5건)
- 00:45 batch2: N2/C7 (N1 정상).
- 00:58 batch3: M1/M4/M5/M6/C1/C2/C3/C4/C6/N3/N4/V2 (12건, C5 사용중→무변경). **P0 전부 완료.**
- 01:00 P0 main 머지(#321)+배포(health 통과).
- 01:15 P1 batch1: P1-2/P1-9/P1-4/P1-7/P1-V6. deferred P1-1/P1-V2, 무변경 P1-V5.
- 01:22 P1 batch2: P1-V1. P1-6 정상, P1-8 기존구현.
- 01:35 P1 batch3: P1-3/P1-5/P1-V4/P1-V3. **P1 완료**.
- 01:45 P1 배포(health 통과).
- 01:52 P2 전부 완료.
- 01:55 P0/P1/P2 배포(health 통과).
- 02:05 2차 감사 → R2 백로그.
- 02:10 R2 batch1: R-1/2/3/4/6/7/8/10 + 검색모달 9/11.
- 02:19 R2 batch2: R-5/R-12/R-16 + 멤버패널 9b/11b.
- 02:25 R2 batch3: R-13/R-14/R-15/R-9b(NotificationInbox).
- 02:30 R2 마무리: R-11b(ParticipantMenu·이모지)·perf(FocusedAside memo·VideoParticipants sort memo). **R2 전부 완료.** deferred: 가상화·구독중앙화·멘션배지·스피커·수동녹화·이모지자동완성.
