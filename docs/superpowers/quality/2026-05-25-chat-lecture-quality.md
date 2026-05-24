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
- [ ] P1-1 채널 목록 멘션 배지(@count)를 일반 unread와 구분 표시. `ChatSidebar`/unread
- [ ] P1-2 접힌 카테고리에 자식 unread 합계 배지. `ChannelCategorySection`
- [ ] P1-3 멘션 전용 브라우저 알림(현재는 모든 메시지 동일 발화, 멘션/채널맥락 없음). `AppShell.tsx:219`
- [ ] P1-4 unread divider("새 메시지" 라인)가 auto-scroll에서 즉시 사라짐 → 명시적 read까지 유지. `MessageList.tsx:504`
- [ ] P1-5 스레드 답글 100개 초과 잘림(load-more 없음). `ThreadPanel.tsx:139`
- [ ] P1-6 replyCount 이중 증가(local + socket 둘 다). `useMessages.ts:289,407`
- [ ] P1-7 새 메시지 인디케이터가 스크롤 영역 내 sticky로 첫 메시지 가림 → 입력창 위 플로팅 pill. `MessageList.tsx:615`
- [ ] P1-8 idle 자동 감지(비활동 N분 → idle). `usePresence.ts`
- [ ] P1-9 첫 DM 시작 진입점(목록 0개면 섹션 숨김). `ChatSidebar.tsx:347`

### 강의(영상)
- [ ] P1-V1 focus 모드 사이드바가 발화자/공유자/본인만 → 전체 참가자 스크롤 스트립. `FocusedAside.tsx:42`
- [ ] P1-V2 스피커(오디오 출력) 기기 선택기 없음. `VideoRoom.tsx:904`
- [ ] P1-V3 녹화 표시(REC 배지)·시작/중지 컨트롤 없음. (RoomEvent.RecordingStatusChanged)
- [ ] P1-V4 mute-all/remove가 `window.confirm()` → 프로젝트 모달. `VideoRoom.tsx:838,866`
- [ ] P1-V5 grid 카메라-off 타일에 이름 라벨 없음. `VideoRoom.tsx:185`
- [ ] P1-V6 화면공유 타일 소유자 이름 라벨(grid/focus). `VideoRoom.tsx:135`

---

## P2 — 폴리시 (시간 남으면)
- [ ] 마크다운 h1~h3 크기 오버라이드(대화 중 과대 텍스트). `MarkdownContent.tsx:21`
- [ ] 전송 중 send 버튼 스피너(`Loader2`). `ChatInput.tsx:676`
- [ ] 코드블록 언어 선택기(붙여넣기 시 plaintext). `ChatInput.tsx:596`
- [ ] 멤버 패널 캐시(열 때마다 스켈레톤 깜빡). `MemberPanel.tsx:61`
- [ ] 솔로 상태 "대기 중" 안내(영상). `VideoRoom.tsx:998`
- [ ] 모바일 리액션 picker 숨김 → MoreActions로. `VideoRoom.tsx:949`
- [ ] ConnectionBanner `role=status aria-live`. `VideoRoom.tsx:1416`
- [ ] BreakoutPanel dead code(`showBreakout=false`) 정리/주석. `VideoPanel.tsx:31`
- [ ] 이모지 `:shortcode:` 인라인 자동완성. `ChatInput.tsx:492`

---

## 진행 로그
- 2026-05-25 00:30 감사 완료(4영역 병렬), 백로그 작성. 루프 시작.
- 00:38 batch1: M2/M3/V1/V3/V4 (5건)
- 00:45 batch2: N2/C7 (N1 정상).
- 00:58 batch3: M1/M4/M5/M6/C1/C2/C3/C4/C6/N3/N4/V2 (12건, C5는 사용중→무변경). **P0 전부 완료.**
